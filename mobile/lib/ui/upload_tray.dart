import 'package:flutter/material.dart';
import '../core/format.dart';
import '../core/uploads.dart';
import 'kit.dart';
import 'theme.dart';

String _eta(double s) {
  if (!s.isFinite || s <= 0) return '';
  if (s < 60) return '${s.ceil()}s left';
  if (s < 3600) return '${(s / 60).ceil()}m left';
  return '${(s / 3600).floor()}h ${((s % 3600) / 60).ceil()}m left';
}

/// Web `UploadTray`: summary header with overall bar, speed + ETA, pause/cancel-all, expandable per-file list.
class UploadTray extends StatefulWidget {
  const UploadTray({super.key, required this.queue});
  final UploadQueue queue;
  @override
  State<UploadTray> createState() => _UploadTrayState();
}

class _UploadTrayState extends State<UploadTray> {
  bool open = false, confirmCancel = false;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.queue,
    builder: (ctx, _) => _build(ctx),
  );

  Widget _build(BuildContext context) {
    final q = widget.queue;
    if (q.tasks.isEmpty) return const SizedBox.shrink();
    final t = Tk.of(context);
    final remaining = q.remaining;
    final pausedN = q.tasks.where((x) => x.status == UpStatus.paused).length;
    final failed = q.errorCount;
    final left = (q.totalBytes - q.sentBytes).clamp(0, 1 << 62);
    final overall = q.totalBytes > 0
        ? q.sentBytes / q.totalBytes
        : (q.total > 0 ? q.doneCount / q.total : 0.0);
    final title = remaining > 0
        ? (pausedN == remaining
              ? 'Paused · $remaining waiting'
              : 'Uploading $remaining file${remaining > 1 ? 's' : ''}')
        : (failed > 0 ? '$failed failed' : 'All done. Smooth.');
    final live = q.tasks.where((x) => x.live).toList();
    final waiting = q.tasks.where((x) => x.status == UpStatus.queued).toList();
    final paused = q.tasks.where((x) => x.status == UpStatus.paused).toList();
    final errs = q.tasks
        .where((x) => x.status == UpStatus.error)
        .take(30)
        .toList();
    final recent = q.tasks
        .where((x) => x.status == UpStatus.done)
        .toList()
        .reversed
        .take(8)
        .toList();

    return Glass(
      strong: true,
      radius: 26,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 8, 6),
            child: Row(
              children: [
                Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    gradient: Tk.grad,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(
                    remaining > 0
                        ? Icons.bolt_rounded
                        : (failed > 0
                              ? Icons.error_outline_rounded
                              : Icons.check_rounded),
                    size: 19,
                    color: Colors.white,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      Text(
                        '${q.doneCount}/${q.total} · ${bytesLabel(q.sentBytes)} of ${bytesLabel(q.totalBytes)}${q.speed > 0 && remaining > 0 ? ' · ${bytesLabel(q.speed)}/s · ${_eta(left / q.speed)}' : ''}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 11.5, color: t.tint(.55)),
                      ),
                    ],
                  ),
                ),
                if (remaining > 0)
                  Btn(
                    icon: q.paused || pausedN == remaining
                        ? Icons.play_arrow_rounded
                        : Icons.pause_rounded,
                    small: true,
                    onTap: () => q.paused || pausedN == remaining
                        ? q.resumeAll()
                        : q.pauseAll(),
                  ),
                if (remaining > 0 || failed > 0) ...[
                  const SizedBox(width: 4),
                  Btn(
                    icon: Icons.block_rounded,
                    small: true,
                    onTap: () => setState(() => confirmCancel = true),
                  ),
                ],
                const SizedBox(width: 4),
                Btn(
                  icon: open
                      ? Icons.expand_more_rounded
                      : Icons.expand_less_rounded,
                  small: true,
                  onTap: () => setState(() => open = !open),
                ),
                if (remaining == 0) ...[
                  const SizedBox(width: 4),
                  Btn(
                    icon: Icons.close_rounded,
                    small: true,
                    onTap: q.clearFinished,
                  ),
                ],
              ],
            ),
          ),
          if (confirmCancel)
            Container(
              margin: const EdgeInsets.fromLTRB(12, 2, 12, 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFF43F5E).withValues(alpha: .1),
                borderRadius: BorderRadius.circular(16),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Cancel all ${q.total - q.doneCount} unfinished uploads?',
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Files already uploaded stay. Everything else is dropped and half-sent data is deleted.',
                    style: TextStyle(fontSize: 12, color: t.tint(.55)),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Btn(
                        label: 'Yes, cancel all',
                        danger: true,
                        small: true,
                        onTap: () {
                          setState(() => confirmCancel = false);
                          q.cancelAll();
                        },
                      ),
                      const SizedBox(width: 8),
                      Btn(
                        label: 'Keep uploading',
                        small: true,
                        onTap: () => setState(() => confirmCancel = false),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
            child: Bar(overall.toDouble(), height: 5),
          ),
          if (open)
            ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.of(context).size.height * .42,
              ),
              child: ListView(
                shrinkWrap: true,
                padding: EdgeInsets.zero,
                children: [
                  if (failed > 0)
                    Container(
                      color: const Color(0xFFF43F5E).withValues(alpha: .06),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 8,
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.warning_amber_rounded,
                            size: 16,
                            color: t.danger,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              '$failed failed',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: t.danger,
                              ),
                            ),
                          ),
                          Btn(
                            label: 'Retry all',
                            icon: Icons.refresh_rounded,
                            small: true,
                            onTap: q.retryFailed,
                          ),
                        ],
                      ),
                    ),
                  for (final x in live.take(30)) _Row(x, q),
                  for (final x in paused.take(30)) _Row(x, q),
                  if (waiting.isNotEmpty) ...[
                    for (final x in waiting.take(15)) _Row(x, q),
                    if (waiting.length > 15)
                      Padding(
                        padding: const EdgeInsets.all(12),
                        child: Text(
                          '+ ${waiting.length - 15} more waiting in line…',
                          style: TextStyle(fontSize: 12, color: t.tint(.5)),
                        ),
                      ),
                  ],
                  for (final x in errs) _Row(x, q),
                  for (final x in recent) _Row(x, q),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row(this.it, this.q);
  final UploadTask it;
  final UploadQueue q;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final pct = it.progress;
    final cat = _catOf(it.name);
    final showBar =
        it.status == UpStatus.uploading ||
        it.status == UpStatus.paused ||
        it.status == UpStatus.finalizing;
    final String sub = switch (it.status) {
      UpStatus.queued => 'Waiting in line…',
      UpStatus.preparing => 'Getting ready…',
      UpStatus.uploading =>
        '${bytesLabel(it.sent)} / ${bytesLabel(it.size)}${it.speed > 0 && it.size > 8 * 1024 * 1024 ? ' · ${bytesLabel(it.speed)}/s' : ''}${it.resumed ? ' · resumed' : ''}',
      UpStatus.paused => 'Paused at ${(pct * 100).round()}%',
      UpStatus.finalizing => 'Sealing & encrypting…',
      UpStatus.done => bytesLabel(it.size),
      UpStatus.error => it.error ?? 'Failed',
      UpStatus.canceled => 'Canceled',
    };
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      child: Row(
        children: [
          NodeIcon(folder: false, category: cat, size: 32),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${it.relDir.isEmpty ? '' : '${it.relDir.join('/')}/'}${it.name}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (showBar)
                  Padding(
                    padding: const EdgeInsets.only(top: 5),
                    child: Bar(it.status == UpStatus.finalizing ? 1 : pct),
                  ),
                Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Text(
                    sub,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 11,
                      color: it.status == UpStatus.error
                          ? t.danger
                          : t.tint(.5),
                    ),
                  ),
                ),
              ],
            ),
          ),
          if (showBar)
            Padding(
              padding: const EdgeInsets.only(left: 6),
              child: Text(
                '${(pct * 100).round()}%',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w800,
                  color: t.cyan,
                ),
              ),
            ),
          if (it.status == UpStatus.done)
            Icon(Icons.check_circle_rounded, size: 18, color: t.ok),
          if (it.status == UpStatus.error)
            Padding(
              padding: const EdgeInsets.only(left: 6),
              child: Btn(
                icon: Icons.refresh_rounded,
                small: true,
                onTap: () => q.resume(it),
              ),
            ),
          if (it.status == UpStatus.paused)
            Padding(
              padding: const EdgeInsets.only(left: 6),
              child: Btn(
                icon: Icons.play_arrow_rounded,
                small: true,
                onTap: () => q.resume(it),
              ),
            ),
          if (it.status == UpStatus.uploading ||
              it.status == UpStatus.preparing)
            Padding(
              padding: const EdgeInsets.only(left: 6),
              child: Btn(
                icon: Icons.pause_rounded,
                small: true,
                onTap: () => q.pause(it),
              ),
            ),
          if (it.unfinished || it.status == UpStatus.error)
            Padding(
              padding: const EdgeInsets.only(left: 4),
              child: Btn(
                icon: Icons.close_rounded,
                small: true,
                onTap: () => q.cancelTask(it),
              ),
            ),
        ],
      ),
    );
  }
}

String _catOf(String name) {
  final e = name.contains('.') ? name.split('.').last.toLowerCase() : '';
  const m = {
    'images': [
      'jpg',
      'jpeg',
      'png',
      'gif',
      'webp',
      'heic',
      'heif',
      'bmp',
      'svg',
      'avif',
      'tiff',
      'raw',
      'dng',
    ],
    'videos': ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', '3gp', 'wmv'],
    'audio': ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus'],
    'documents': [
      'pdf',
      'doc',
      'docx',
      'xls',
      'xlsx',
      'ppt',
      'pptx',
      'txt',
      'md',
      'csv',
      'rtf',
      'odt',
    ],
    'archives': ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'],
    'apps': [
      'apk',
      'aab',
      'xapk',
      'apks',
      'apkm',
      'ipa',
      'exe',
      'msi',
      'dmg',
      'pkg',
      'deb',
      'rpm',
      'appimage',
      'jar',
    ],
    'code': [
      'js',
      'ts',
      'py',
      'java',
      'kt',
      'dart',
      'c',
      'cpp',
      'go',
      'rs',
      'html',
      'css',
      'json',
      'yml',
      'yaml',
      'sh',
      'sql',
    ],
  };
  for (final k in m.entries) {
    if (k.value.contains(e)) return k.key;
  }
  return 'other';
}
