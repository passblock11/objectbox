import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'api.dart';

enum UpStatus {
  queued,
  preparing,
  uploading,
  finalizing,
  paused,
  done,
  error,
  canceled,
}

class UploadTask {
  UploadTask({
    required this.id,
    required this.path,
    required this.name,
    required this.size,
    required this.parentId,
    this.relDir = const [],
    this.resumed = false,
  });
  final int id;
  final String path;
  final String name;
  final int size;
  final String? parentId;
  final List<String>
  relDir; // sub-folders to create under parentId (folder uploads)
  bool resumed; // restored after an app restart / chunks found on the server
  UpStatus status = UpStatus.queued;
  int sent = 0;
  double speed = 0; // bytes/s, smoothed
  String? error;
  String? uploadId;
  final tokens = <CancelToken>{};
  int _lastBytes = 0;
  int _lastAt = 0;

  bool get live =>
      status == UpStatus.preparing ||
      status == UpStatus.uploading ||
      status == UpStatus.finalizing;
  bool get unfinished =>
      live || status == UpStatus.queued || status == UpStatus.paused;
  double get progress => size == 0
      ? (status == UpStatus.done ? 1 : 0)
      : (sent / size).clamp(0, 1).toDouble();

  void cancelRequests() {
    for (final t in tokens.toList()) {
      t.cancel();
    }
    tokens.clear();
  }

  void _sample() {
    final now = DateTime.now().millisecondsSinceEpoch;
    if (_lastAt == 0) {
      _lastAt = now;
      _lastBytes = sent;
      return;
    }
    final dt = now - _lastAt;
    if (dt < 400) return;
    final inst = (sent - _lastBytes) * 1000 / dt;
    speed = speed == 0 ? max(0, inst) : speed * .6 + max(0, inst) * .4;
    _lastAt = now;
    _lastBytes = sent;
  }
}

const _quickMax = 8 * 1024 * 1024;
const _taskParallel = 3;
const _chunkParallel = 3;
const _retries = 6;

/// Small files go in ONE request, big ones in resumable parallel chunks (same protocol as the web app).
class UploadQueue extends ChangeNotifier {
  UploadQueue(this._api);

  ApiClient _api;
  set api(ApiClient a) => _api = a;

  final List<UploadTask> tasks = [];
  int _seq = 0;
  int _running = 0;
  bool paused = false;
  final ValueNotifier<int> finished = ValueNotifier(0);
  final _folderCache = <String, String?>{};

  // aggregate stats (kept O(1) so thousands of files never slow the UI)
  int doneCount = 0, errorCount = 0, totalBytes = 0, doneBytes = 0;
  double speed = 0;
  int _spBytes = 0, _spAt = 0;

  int get total => tasks.length;
  int get remaining => tasks.where((t) => t.unfinished).length;
  bool get busy => remaining > 0;
  int get sentBytes {
    var s = doneBytes;
    for (final t in tasks) {
      if (t.status != UpStatus.done && t.status != UpStatus.canceled)
        s += t.sent;
    }
    return s;
  }

  Timer? _tick;
  void _notify() {
    _tick ??= Timer(const Duration(milliseconds: 250), () {
      _tick = null;
      _globalSpeed();
      notifyListeners();
    });
  }

  void _globalSpeed() {
    final now = DateTime.now().millisecondsSinceEpoch;
    final b = sentBytes;
    if (_spAt != 0 && now - _spAt >= 400) {
      final inst = max(0, b - _spBytes) * 1000 / (now - _spAt);
      speed = speed == 0 ? inst : speed * .6 + inst * .4;
      if (!tasks.any((t) => t.live)) speed = 0;
      _spBytes = b;
      _spAt = now;
    } else if (_spAt == 0) {
      _spBytes = b;
      _spAt = now;
    }
  }

  /* ---------- persistence ---------- */
  Timer? _saveTimer;
  void _save() {
    _saveTimer?.cancel();
    _saveTimer = Timer(const Duration(seconds: 1), () async {
      final pending = tasks
          .where((t) => t.unfinished || t.status == UpStatus.error)
          .take(3000);
      final p = await SharedPreferences.getInstance();
      if (pending.isEmpty) {
        await p.remove('objectbox.uploads');
      } else {
        await p.setString(
          'objectbox.uploads',
          jsonEncode([
            for (final t in pending)
              {
                'p': t.path,
                'n': t.name,
                's': t.size,
                'f': t.parentId,
                'd': t.relDir,
              },
          ]),
        );
      }
    });
  }

  Future<void> restore() async {
    if (tasks.isNotEmpty) return;
    final p = await SharedPreferences.getInstance();
    final raw = p.getString('objectbox.uploads');
    if (raw == null) return;
    try {
      for (final j in jsonDecode(raw) as List) {
        final path = j['p'] as String;
        if (!File(path).existsSync()) continue;
        _addTask(
          UploadTask(
            id: ++_seq,
            path: path,
            name: j['n'] as String,
            size: j['s'] as int,
            parentId: j['f'] as String?,
            relDir: [
              for (final x in (j['d'] as List? ?? const [])) x as String,
            ],
            resumed: true,
          ),
        );
      }
    } catch (_) {}
    _pump();
    notifyListeners();
  }

  /* ---------- public ---------- */
  void _addTask(UploadTask t) {
    tasks.add(t);
    totalBytes += t.size;
  }

  /// [files] with optional sub-folder paths (for folder uploads). Smallest first so tiny files never wait behind a big one.
  void add(List<(File, List<String>)> files, String? parentId) {
    final entries = [for (final f in files) (f.$1, f.$2, f.$1.lengthSync())]
      ..sort((a, b) => a.$3.compareTo(b.$3));
    for (final (f, dir, len) in entries) {
      _addTask(
        UploadTask(
          id: ++_seq,
          path: f.path,
          name: f.uri.pathSegments.last,
          size: len,
          parentId: parentId,
          relDir: dir,
        ),
      );
    }
    _pump();
    _save();
    notifyListeners();
  }

  void pause(UploadTask t) {
    if (!t.unfinished || t.status == UpStatus.paused) return;
    final wasLive = t.live;
    t.status = UpStatus.paused;
    if (wasLive) t.cancelRequests();
    _save();
    notifyListeners();
  }

  void resume(UploadTask t) {
    if (t.status != UpStatus.paused && t.status != UpStatus.error) return;
    t.status = UpStatus.queued;
    t.error = null;
    _pump();
    notifyListeners();
  }

  void pauseAll() {
    paused = true;
    for (final t in tasks) {
      if (t.status == UpStatus.queued || t.live) pause(t);
    }
    notifyListeners();
  }

  void resumeAll() {
    paused = false;
    for (final t
        in tasks
            .where(
              (t) => t.status == UpStatus.paused || t.status == UpStatus.error,
            )
            .toList()) {
      t.status = UpStatus.queued;
      t.error = null;
    }
    _pump();
    notifyListeners();
  }

  void cancelTask(UploadTask t) {
    if (t.status == UpStatus.done || t.status == UpStatus.canceled) return;
    t.status = UpStatus.canceled;
    t.cancelRequests();
    if (t.uploadId != null)
      unawaited(_api.delete('/uploads/${t.uploadId}').catchError((_) {}));
    _save();
    notifyListeners();
  }

  /// Stops everything: queued files dropped, requests aborted, half-sent uploads removed on the server.
  Future<void> cancelAll() async {
    for (final t in tasks) {
      if (t.status != UpStatus.done) {
        t.status = UpStatus.canceled;
        t.cancelRequests();
      }
    }
    tasks.clear();
    doneCount = errorCount = totalBytes = doneBytes = 0;
    speed = 0;
    paused = false;
    _save();
    notifyListeners();
    try {
      await _api.clearUnfinishedUploads();
    } catch (_) {}
  }

  void retryFailed() {
    for (final t in tasks.where((t) => t.status == UpStatus.error)) {
      t.status = UpStatus.queued;
      t.error = null;
      t.sent = 0;
      errorCount = max(0, errorCount - 1);
    }
    _pump();
    notifyListeners();
  }

  void clearFinished() {
    tasks.removeWhere(
      (t) => t.status == UpStatus.done || t.status == UpStatus.canceled,
    );
    if (tasks.isEmpty) {
      doneCount = errorCount = totalBytes = doneBytes = 0;
    }
    _save();
    notifyListeners();
  }

  /* ---------- engine ---------- */
  void _pump() {
    if (paused) return;
    while (_running < _taskParallel) {
      final next = tasks.where((t) => t.status == UpStatus.queued).firstOrNull;
      if (next == null) return;
      next.status = UpStatus.preparing;
      _running++;
      unawaited(_run(next));
    }
  }

  Future<String?> _parentFor(UploadTask t) async {
    if (t.relDir.isEmpty) return t.parentId;
    final key = '${t.parentId ?? ''}|${t.relDir.join('/')}';
    if (_folderCache.containsKey(key)) return _folderCache[key];
    final r = await _api.post(
      '/folders/ensure',
      body: {'parentId': t.parentId, 'path': t.relDir},
    );
    return _folderCache[key] = r['id'] as String?;
  }

  Future<void> _run(UploadTask t) async {
    try {
      final parent = await _retry(t, () => _parentFor(t));
      if (t.status == UpStatus.canceled || t.status == UpStatus.paused) return;
      if (t.resumed && await _alreadyThere(t, parent)) {
        t.sent = t.size;
      } else {
        t.status = UpStatus.uploading;
        if (t.size <= _quickMax) {
          await _retry(t, () => _quick(t, parent));
        } else {
          await _chunked(t, parent);
        }
      }
      if (t.live) {
        t.status = UpStatus.done;
        t.sent = t.size;
        t.speed = 0;
        doneCount++;
        doneBytes += t.size;
        finished.value++;
      }
    } on ApiException catch (e) {
      if (t.live) {
        t.status = UpStatus.error;
        t.error = e.message;
        errorCount++;
      }
    } catch (e) {
      if (t.live) {
        t.status = UpStatus.error;
        t.error = e is FileSystemException
            ? 'File is no longer available'
            : 'Upload failed';
        errorCount++;
      }
    } finally {
      t.tokens.clear();
      _running--;
      _pump();
      _save();
      _notify();
    }
  }

  Future<bool> _alreadyThere(UploadTask t, String? parent) async {
    try {
      final r = await _api.post(
        '/uploads/exists',
        body: {
          'items': [
            {'parentId': parent, 'name': t.name, 'size': t.size},
          ],
        },
      );
      return (r['exists'] as List).first == true;
    } catch (_) {
      return false;
    }
  }

  Future<T> _retry<T>(UploadTask t, Future<T> Function() fn) async {
    for (var a = 0; ; a++) {
      try {
        return await fn();
      } on ApiException catch (e) {
        final retriable =
            e.status == 0 ||
            e.status == 408 ||
            e.status == 429 ||
            e.status >= 500;
        if (!t.live || !retriable || a >= _retries) rethrow;
        await Future.delayed(
          Duration(
            milliseconds:
                min(8000, 500 * pow(2, a).toInt()) + Random().nextInt(300),
          ),
        );
      }
    }
  }

  Future<dynamic> _send(
    UploadTask t,
    String method,
    String path,
    Stream<List<int>> data,
    int length, {
    Map<String, dynamic>? query,
    void Function(int)? onSent,
  }) async {
    final token = CancelToken();
    t.tokens.add(token);
    try {
      final r = await _api.dio.request(
        path,
        data: data,
        queryParameters: query,
        cancelToken: token,
        onSendProgress: (s, _) => onSent?.call(s),
        options: Options(
          method: method,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': length,
          },
        ),
      );
      return _api.unwrap(r);
    } on DioException {
      throw ApiException(0, 'Network error');
    } finally {
      t.tokens.remove(token);
    }
  }

  Future<void> _quick(UploadTask t, String? parent) async {
    final f = File(t.path);
    final len = await f.length();
    t.sent = 0;
    await _send(
      t,
      'POST',
      '/uploads/quick',
      len == 0 ? const Stream<List<int>>.empty() : f.openRead(),
      len,
      query: {
        if (parent != null) 'parentId': parent,
        'name': t.name,
        'size': len,
      },
      onSent: (s) {
        t.sent = s;
        t._sample();
        _notify();
      },
    );
  }

  Future<void> _chunked(UploadTask t, String? parent) async {
    final f = File(t.path);
    final stat = await f.stat();
    final init = await _retry(
      t,
      () => _api.post(
        '/uploads',
        body: {
          'parentId': parent,
          'name': t.name,
          'size': t.size,
          'fingerprint':
              '${t.name}:${t.size}:${stat.modified.millisecondsSinceEpoch}',
        },
      ),
    );
    if (init['exists'] == true) {
      t.sent = t.size;
      return;
    }
    final id = init['uploadId'] as String;
    t.uploadId = id;
    final cs = (init['chunkSize'] as num).toInt();
    final totalChunks = (init['totalChunks'] as num).toInt();
    final have = <int>{
      for (final i in (init['received'] as List)) (i as num).toInt(),
    };
    if (have.isNotEmpty) t.resumed = true;
    int sizeOf(int i) => min(cs, t.size - i * cs);
    var completed = have.fold<int>(0, (s, i) => s + sizeOf(i));
    final inflight = <int, int>{};
    void report() {
      t.sent = completed + inflight.values.fold(0, (a, b) => a + b);
      t._sample();
      _notify();
    }

    report();
    final queue = [
      for (var i = 0; i < totalChunks; i++)
        if (!have.contains(i)) i,
    ];
    Object? failure;
    Future<void> worker() async {
      while (failure == null && t.live && queue.isNotEmpty) {
        final i = queue.removeAt(0);
        try {
          await _retry(
            t,
            () => _send(
              t,
              'PUT',
              '/uploads/$id/chunks/$i',
              f.openRead(i * cs, i * cs + sizeOf(i)),
              sizeOf(i),
              onSent: (s) {
                inflight[i] = s;
                report();
              },
            ),
          );
          inflight.remove(i);
          completed += sizeOf(i);
          report();
        } catch (e) {
          inflight.remove(i);
          failure = e;
        }
      }
    }

    await Future.wait([
      for (var w = 0; w < min(_chunkParallel, max(1, queue.length)); w++)
        worker(),
    ]);
    if (!t.live) return; // paused or canceled meanwhile
    if (failure != null) throw failure!;
    t.status = UpStatus.finalizing;
    _notify();
    await _retry(
      t,
      () => _api.post('/uploads/$id/complete', body: <String, dynamic>{}),
    );
  }
}
