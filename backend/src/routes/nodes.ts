import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { all, audit, get, marks, run, tx, type NodeRow } from '../db.js';
import { newId } from '../crypto.js';
import { AppError, bad, notFound, parse } from '../errors.js';
import { auth } from '../security.js';
import { CATEGORIES, classify, cleanName, descendantIds, ownedFolderOrRoot, owned, pathOf, purge, serialize, uniqueName } from '../nodes.js';

const ids = z.object({ ids: z.array(z.string().max(64)).min(1).max(1000) });

export default async function (app: FastifyInstance) {
  app.addHook('preHandler', auth);

  app.get('/list', async (req) => {
    const u = req.user!;
    const q = parse(z.object({
      view: z.string().default('files'), parent: z.string().optional(), q: z.string().max(100).optional(),
      sort: z.enum(['name', 'size', 'updated']).default('name'), order: z.enum(['asc', 'desc']).default('asc'),
      foldersOnly: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(1000).default(300), offset: z.coerce.number().int().min(0).default(0),
    }), req.query);

    let where = 'user_id=? AND trashed_at IS NULL';
    const args: (string | number)[] = [u.id];
    let order = '';
    let recent = false;
    let parentId: string | null = null;

    if (q.q?.trim()) {
      where += " AND name LIKE ? ESCAPE '\\'";
      args.push('%' + q.q.trim().replace(/[\\%_]/g, '\\$&') + '%');
    } else if (q.view === 'files') {
      parentId = ownedFolderOrRoot(u.id, q.parent);
      where += " AND COALESCE(parent_id,'')=?";
      args.push(parentId ?? '');
    } else if (q.view === 'recent') {
      where += " AND kind='file'"; order = 'updated_at DESC'; recent = true;
    } else if (q.view === 'starred') {
      where += ' AND starred=1';
    } else if (q.view === 'shared') {
      where += ' AND id IN (SELECT node_id FROM shares)';
    } else if (q.view === 'trash') {
      where = 'user_id=? AND trashed_at IS NOT NULL AND trash_root=1'; order = 'trashed_at DESC';
    } else if (q.view.startsWith('cat:')) {
      const c = q.view.slice(4);
      if (!(CATEGORIES as readonly string[]).includes(c)) throw bad('Unknown category');
      where += " AND kind='file' AND category=?"; args.push(c);
    } else throw bad('Unknown view');

    if (q.foldersOnly) where += " AND kind='folder'";
    if (!order) {
      const col = { name: 'name COLLATE NOCASE', size: 'size', updated: 'updated_at' }[q.sort];
      order = `kind='folder' DESC, ${col} ${q.order === 'desc' ? 'DESC' : 'ASC'}`;
    }
    const total = Math.min(get<{ c: number }>(`SELECT COUNT(*) c FROM nodes WHERE ${where}`, ...args)!.c, recent ? 60 : Infinity);
    const rows = all<NodeRow>(`SELECT * FROM nodes WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`, ...args, recent ? Math.max(0, Math.min(q.limit, 60 - q.offset)) : q.limit, q.offset);
    return { items: rows.map(serialize), path: pathOf(parentId), total, offset: q.offset };
  });

  app.post('/folders', async (req) => {
    const b = parse(z.object({ parentId: z.string().nullable().optional(), name: z.string() }), req.body);
    const u = req.user!;
    const parent = ownedFolderOrRoot(u.id, b.parentId);
    const name = cleanName(b.name);
    const id = newId(), now = Date.now();
    tx(() => {
      if (get('SELECT 1 FROM nodes WHERE user_id=? AND COALESCE(parent_id,\'\')=? AND name=? COLLATE NOCASE AND trashed_at IS NULL', u.id, parent ?? '', name)) throw new AppError(409, 'Something with that name already exists here');
      run("INSERT INTO nodes(id,user_id,parent_id,kind,name,created_at,updated_at) VALUES(?,?,?,'folder',?,?,?)", id, u.id, parent, name, now, now);
    });
    audit(u, 'folder.create', name, req.ip);
    return { node: serialize(owned(u.id, id)) };
  });

  // Used by folder uploads: make sure a/b/c exists, return leaf id.
  app.post('/folders/ensure', async (req) => {
    const b = parse(z.object({ parentId: z.string().nullable().optional(), path: z.array(z.string()).min(1).max(64) }), req.body);
    const u = req.user!;
    let cur = ownedFolderOrRoot(u.id, b.parentId);
    const names = b.path.map(cleanName);
    tx(() => {
      for (const name of names) {
        const hit = get<NodeRow>("SELECT * FROM nodes WHERE user_id=? AND COALESCE(parent_id,'')=? AND name=? COLLATE NOCASE AND trashed_at IS NULL AND kind='folder'", u.id, cur ?? '', name);
        if (hit) { cur = hit.id; continue; }
        const id = newId(), now = Date.now();
        run("INSERT INTO nodes(id,user_id,parent_id,kind,name,created_at,updated_at) VALUES(?,?,?,'folder',?,?,?)", id, u.id, cur, uniqueName(u.id, cur, name), now, now);
        cur = id;
      }
    });
    return { id: cur };
  });

  app.patch('/nodes/:id', async (req) => {
    const u = req.user!;
    const n = owned(u.id, (req.params as any).id);
    if (n.trashed_at) throw bad('Restore it first');
    const b = parse(z.object({ name: z.string().optional(), starred: z.boolean().optional() }), req.body);
    if (b.name !== undefined) {
      const name = cleanName(b.name);
      if (get("SELECT 1 FROM nodes WHERE user_id=? AND COALESCE(parent_id,'')=? AND name=? COLLATE NOCASE AND trashed_at IS NULL AND id<>?", u.id, n.parent_id ?? '', name, n.id)) throw new AppError(409, 'Something with that name already exists here');
      const c = n.kind === 'file' ? classify(name) : { category: null, mime: null };
      run('UPDATE nodes SET name=?, category=?, mime=?, updated_at=? WHERE id=?', name, c.category, c.mime, Date.now(), n.id);
      audit(u, 'rename', `${n.name} → ${name}`, req.ip);
    }
    if (b.starred !== undefined) run('UPDATE nodes SET starred=? WHERE id=?', b.starred ? 1 : 0, n.id);
    return { node: serialize(owned(u.id, n.id)) };
  });

  app.post('/nodes/move', async (req) => {
    const u = req.user!;
    const b = parse(ids.extend({ parentId: z.string().nullable() }), req.body);
    const dest = ownedFolderOrRoot(u.id, b.parentId);
    tx(() => {
      for (const id of b.ids) {
        const n = owned(u.id, id);
        if (n.trashed_at) throw bad('Cannot move trashed items');
        if (n.kind === 'folder' && dest && descendantIds(n.id).includes(dest)) throw bad("Can't move a folder into itself");
        if ((n.parent_id ?? null) === dest) continue;
        run('UPDATE nodes SET parent_id=?, name=?, updated_at=? WHERE id=?', dest, uniqueName(u.id, dest, n.name), Date.now(), n.id);
      }
    });
    audit(u, 'move', `${b.ids.length} item(s)`, req.ip);
    return { ok: true };
  });

  app.post('/nodes/trash', async (req) => {
    const u = req.user!;
    const b = parse(ids, req.body);
    const ts = Date.now();
    tx(() => {
      for (const id of b.ids) {
        const n = owned(u.id, id);
        if (n.trashed_at) continue;
        const d = descendantIds(n.id);
        for (let i = 0; i < d.length; i += 500) {
          const part = d.slice(i, i + 500);
          run(`UPDATE nodes SET trashed_at=? WHERE trashed_at IS NULL AND id IN (${marks(part.length)})`, ts, ...part);
        }
        run('UPDATE nodes SET trash_root=1 WHERE id=?', n.id);
      }
    });
    audit(u, 'trash', `${b.ids.length} item(s)`, req.ip);
    return { ok: true };
  });

  app.post('/nodes/restore', async (req) => {
    const u = req.user!;
    const b = parse(ids, req.body);
    tx(() => {
      for (const id of b.ids) {
        const n = owned(u.id, id);
        if (!n.trashed_at || !n.trash_root) continue;
        const p = n.parent_id ? get<NodeRow>('SELECT * FROM nodes WHERE id=?', n.parent_id) : undefined;
        const parent = p && !p.trashed_at ? p.id : null;
        const name = uniqueName(u.id, parent, n.name);
        const ts = n.trashed_at;
        run('UPDATE nodes SET trashed_at=NULL, trash_root=0, parent_id=?, name=?, updated_at=? WHERE id=?', parent, name, Date.now(), n.id);
        const d = descendantIds(n.id).filter((x) => x !== n.id);
        for (let i = 0; i < d.length; i += 500) {
          const part = d.slice(i, i + 500);
          run(`UPDATE nodes SET trashed_at=NULL WHERE trashed_at=? AND id IN (${marks(part.length)})`, ts, ...part);
        }
      }
    });
    return { ok: true };
  });

  // Permanent delete — only things already in the trash.
  app.post('/nodes/delete', async (req) => {
    const u = req.user!;
    const b = parse(ids, req.body);
    const targets = b.ids.map((id) => owned(u.id, id));
    if (targets.some((t) => !t.trashed_at || !t.trash_root)) throw bad('Only items in the trash can be deleted forever');
    await purge(targets.map((t) => t.id));
    audit(u, 'delete.permanent', `${targets.length} item(s)`, req.ip);
    return { ok: true };
  });

  // Background work still running on the server (survives page reloads): files being erased from disk.
  app.get('/jobs', async () => ({ purging: get<{ n: number }>('SELECT COUNT(*) n FROM purge_queue')?.n ?? 0 }));

  app.post('/trash/empty', async (req) => {
    const u = req.user!;
    const roots = all<{ id: string }>('SELECT id FROM nodes WHERE user_id=? AND trash_root=1 AND trashed_at IS NOT NULL', u.id).map((r) => r.id);
    await purge(roots);
    audit(u, 'trash.empty', `${roots.length} item(s)`, req.ip);
    return { ok: true };
  });

  app.get('/nodes/:id', async (req) => {
    const n = owned(req.user!.id, (req.params as any).id);
    if (!n) throw notFound();
    return { node: serialize(n), path: pathOf(n.parent_id) };
  });
}
