import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/api.dart';
import '../core/models.dart';
import 'kit.dart';
import 'theme.dart';

/// Folder browser. Returns '' for "My Files" (root), a folder id, or null when dismissed.
Future<String?> pickFolderSheet(
  BuildContext context,
  ApiClient api, {
  required int count,
  List<String> exclude = const [],
}) {
  String? cur;
  return showSheet<String>(
    context,
    title: 'Move $count item${count > 1 ? 's' : ''}',
    tall: true,
    body: (ctx) => StatefulBuilder(
      builder: (ctx, set) {
        final t = Tk.of(ctx);
        return FutureBuilder<ListResult>(
          key: ValueKey(cur),
          future: api.list(parent: cur, foldersOnly: true, limit: 500),
          builder: (ctx, snap) {
            final path = snap.data?.path ?? const <Crumb>[];
            final folders =
                snap.data?.items
                    .where((e) => e.isFolder && !exclude.contains(e.id))
                    .toList() ??
                const <FileNode>[];
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Wrap(
                  spacing: 4,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    InkWell(
                      onTap: () => set(() => cur = null),
                      child: Padding(
                        padding: const EdgeInsets.all(4),
                        child: Text(
                          'My Files',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            color: cur == null ? t.text : t.cyan,
                          ),
                        ),
                      ),
                    ),
                    for (final c in path) ...[
                      Icon(
                        Icons.chevron_right_rounded,
                        size: 16,
                        color: t.tint(.4),
                      ),
                      InkWell(
                        onTap: () => set(() => cur = c.id),
                        child: Padding(
                          padding: const EdgeInsets.all(4),
                          child: Text(
                            c.name,
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              color: c.id == cur ? t.text : t.cyan,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 8),
                if (!snap.hasData)
                  const Padding(
                    padding: EdgeInsets.all(30),
                    child: Center(child: Spin(size: 24)),
                  ),
                if (snap.hasData && folders.isEmpty)
                  Padding(
                    padding: const EdgeInsets.all(20),
                    child: Text(
                      'No sub-folders here.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: t.tint(.45)),
                    ),
                  ),
                for (final f in folders)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const FolderArt(size: 30),
                    title: Text(
                      f.name,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    trailing: Icon(
                      Icons.chevron_right_rounded,
                      color: t.tint(.4),
                    ),
                    onTap: () => set(() => cur = f.id),
                  ),
                const SizedBox(height: 10),
                Btn(
                  label: 'Move here',
                  icon: Icons.drive_file_move_rounded,
                  primary: true,
                  expand: true,
                  onTap: () => Navigator.pop(ctx, cur ?? ''),
                ),
              ],
            );
          },
        );
      },
    ),
  );
}

String dateLabel(int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  return '${d.day}/${d.month}/${d.year}';
}

Future<void> shareSheet(
  BuildContext context,
  ApiClient api,
  FileNode node, {
  VoidCallback? onChanged,
}) {
  final pw = TextEditingController(), max = TextEditingController();
  var exp = '168';
  var busy = false;
  var links = <Map<String, dynamic>>[];
  var started = false;
  return showSheet(
    context,
    title: 'Share link',
    tall: true,
    body: (ctx) => StatefulBuilder(
      builder: (ctx, set) {
        final t = Tk.of(ctx);
        Future<void> load() async {
          try {
            final all = await api.shares();
            if (ctx.mounted)
              set(
                () => links = all.where((s) => s['nodeId'] == node.id).toList(),
              );
          } catch (_) {}
        }

        if (!started) {
          started = true;
          load();
        }
        Future<void> create() async {
          set(() => busy = true);
          try {
            final hours = int.tryParse(exp) ?? 0;
            final url = await api.createShare(
              node.id,
              password: pw.text.isEmpty ? null : pw.text,
              expiresInHours: hours == 0 ? null : hours,
              maxDownloads: int.tryParse(max.text),
            );
            await Clipboard.setData(ClipboardData(text: url));
            if (ctx.mounted) toast(ctx, 'Link copied');
            pw.clear();
            max.clear();
            onChanged?.call();
            await load();
          } on ApiException catch (e) {
            if (ctx.mounted) toast(ctx, e.message, err: true);
          }
          if (ctx.mounted) set(() => busy = false);
        }

        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              node.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontWeight: FontWeight.w700, color: t.tint(.7)),
            ),
            const SizedBox(height: 4),
            Text(
              'Links only work from allowed IP addresses — everyone else still hits the wall.',
              style: TextStyle(fontSize: 12, color: t.tint(.45)),
            ),
            const SizedBox(height: 14),
            Field(
              c: pw,
              label: 'Password',
              hint: 'optional (4+ characters)',
              obscure: true,
            ),
            const SizedBox(height: 12),
            Text(
              'EXPIRES',
              style: TextStyle(
                fontSize: 11,
                letterSpacing: .9,
                color: t.label,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final o in const [
                  ('0', 'Never'),
                  ('1', '1 hour'),
                  ('24', '1 day'),
                  ('168', '7 days'),
                  ('720', '30 days'),
                ])
                  ChoiceChip(
                    label: Text(o.$2),
                    selected: exp == o.$1,
                    onSelected: (_) => set(() => exp = o.$1),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            Field(
              c: max,
              label: 'Max downloads',
              hint: 'unlimited',
              number: true,
            ),
            const SizedBox(height: 14),
            Btn(
              label: 'Create & copy link',
              icon: Icons.link_rounded,
              primary: true,
              expand: true,
              busy: busy,
              onTap: create,
            ),
            const SizedBox(height: 20),
            Text(
              'ACTIVE LINKS',
              style: TextStyle(
                fontSize: 11,
                letterSpacing: .9,
                color: t.label,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 8),
            if (links.isEmpty)
              Text(
                'No links yet.',
                style: TextStyle(fontSize: 13, color: t.tint(.4)),
              ),
            for (final l in links)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Glass(
                  radius: 16,
                  padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${l['downloads']}${l['maxDownloads'] != null ? '/${l['maxDownloads']}' : ''} downloads${(l['hasPassword'] == 1 || l['hasPassword'] == true) ? ' · locked' : ''}',
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              l['expiresAt'] != null
                                  ? 'expires ${dateLabel((l['expiresAt'] as num).toInt())}'
                                  : 'never expires',
                              style: TextStyle(
                                fontSize: 11,
                                color: t.tint(.45),
                              ),
                            ),
                          ],
                        ),
                      ),
                      Btn(
                        icon: Icons.copy_rounded,
                        small: true,
                        onTap: () async {
                          await Clipboard.setData(
                            ClipboardData(
                              text: api.shareUrl(l['token'] as String),
                            ),
                          );
                          if (ctx.mounted) toast(ctx, 'Copied');
                        },
                      ),
                      const SizedBox(width: 6),
                      Btn(
                        icon: Icons.delete_outline_rounded,
                        small: true,
                        danger: true,
                        onTap: () async {
                          await api.revokeShare(l['id'] as String);
                          onChanged?.call();
                          load();
                        },
                      ),
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    ),
  );
}
