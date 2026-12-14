import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { config } from './config.js';

export const db = new DatabaseSync(config.dbFile);
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user', quota_bytes INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0,
  totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0, totp_last_step INTEGER NOT NULL DEFAULT 0,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL, ip TEXT, ua TEXT);
CREATE TABLE IF NOT EXISTS nodes(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES nodes(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK(kind IN('file','folder')),
  name TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0, mime TEXT, category TEXT,
  starred INTEGER NOT NULL DEFAULT 0, has_thumb INTEGER NOT NULL DEFAULT 0,
  trashed_at INTEGER, trash_root INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS ux_nodes_name ON nodes(user_id, COALESCE(parent_id,''), name COLLATE NOCASE) WHERE trashed_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_nodes_parent ON nodes(user_id, parent_id);
-- cascade deletes and the recursive tree walks look rows up by parent_id ALONE; without this they scan the whole table per row (O(n²))
CREATE INDEX IF NOT EXISTS ix_nodes_parent_only ON nodes(parent_id);
CREATE INDEX IF NOT EXISTS ix_nodes_cat ON nodes(user_id, category) WHERE trashed_at IS NULL;
CREATE TABLE IF NOT EXISTS uploads(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, parent_id TEXT,
  name TEXT NOT NULL, size INTEGER NOT NULL, chunk_size INTEGER NOT NULL, total_chunks INTEGER NOT NULL,
  fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS upload_chunks(
  upload_id TEXT NOT NULL REFERENCES uploads(id) ON DELETE CASCADE, idx INTEGER NOT NULL, PRIMARY KEY(upload_id, idx)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS shares(
  id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, pass_hash TEXT, expires_at INTEGER,
  max_downloads INTEGER, downloads INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS purge_queue(id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, user_id TEXT, username TEXT, action TEXT NOT NULL, detail TEXT, ip TEXT);
`);

const cache = new Map<string, ReturnType<DatabaseSync['prepare']>>();
const st = (sql: string) => {
  let s = cache.get(sql);
  if (!s) cache.set(sql, (s = db.prepare(sql)));
  return s;
};

export type P = SQLInputValue;
export const get = <T>(sql: string, ...p: P[]) => st(sql).get(...p) as T | undefined;
export const all = <T>(sql: string, ...p: P[]) => st(sql).all(...p) as T[];
export const run = (sql: string, ...p: P[]) => st(sql).run(...p);
export const marks = (n: number) => Array.from({ length: n }, () => '?').join(',');

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export interface UserRow {
  id: string; username: string; pass_hash: string; role: 'admin' | 'user'; quota_bytes: number; disabled: number;
  totp_secret: string | null; totp_enabled: number; totp_last_step: number; failed_logins: number; locked_until: number; created_at: number;
}
export interface NodeRow {
  id: string; user_id: string; parent_id: string | null; kind: 'file' | 'folder'; name: string; size: number;
  mime: string | null; category: string | null; starred: number; has_thumb: number; trashed_at: number | null;
  trash_root: number; created_at: number; updated_at: number;
}

export function audit(user: { id: string; username: string } | null, action: string, detail: string, ip: string) {
  run('INSERT INTO audit(ts,user_id,username,action,detail,ip) VALUES(?,?,?,?,?,?)', Date.now(), user?.id ?? null, user?.username ?? null, action, detail.slice(0, 500), ip);
}
