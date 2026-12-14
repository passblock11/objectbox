import 'dart:async';
import 'package:dio/dio.dart';
import 'models.dart';

class ApiException implements Exception {
  ApiException(this.status, this.message);
  final int status;
  final String message;
  bool get unauthorized => status == 401;
  @override
  String toString() => message;
}

const cookieName = 'objectbox_sid';

/// Thin client for the ObjectBox HTTP API. Auth is the server's opaque session cookie, kept by hand.
class ApiClient {
  ApiClient(
    String serverUrl, {
    String? sid,
    this.onSession,
    this.onUnauthorized,
  }) : baseUrl = serverUrl.replaceAll(RegExp(r'/+$'), ''),
       _sid = sid {
    dio = Dio(
      BaseOptions(
        baseUrl: '$baseUrl/api',
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(minutes: 2),
        sendTimeout: const Duration(minutes: 10),
        validateStatus: (_) => true, // we map every status ourselves
      ),
    );
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (o, h) {
          o.headers['X-ObjectBox'] = '1';
          if (_sid != null) o.headers['Cookie'] = '$cookieName=$_sid';
          h.next(o);
        },
        onResponse: (r, h) {
          for (final c in r.headers['set-cookie'] ?? const <String>[]) {
            final m = RegExp('$cookieName=([^;]*)').firstMatch(c);
            if (m != null) {
              final v = m.group(1)!;
              _sid = v.isEmpty ? null : v;
              onSession?.call(_sid);
            }
          }
          h.next(r);
        },
      ),
    );
  }

  final String baseUrl;
  late final Dio dio;
  String? _sid;
  final void Function(String? sid)? onSession;
  final void Function()? onUnauthorized;

  String? get sid => _sid;
  bool get hasSession => _sid != null;

  /// Headers for image / video widgets that load straight from the server.
  Map<String, String> get authHeaders => {
    'X-ObjectBox': '1',
    if (_sid != null) 'Cookie': '$cookieName=$_sid',
  };

  String thumbUrl(String id) => '$baseUrl/api/files/$id/thumb';
  String contentUrl(String id, {bool download = false}) =>
      '$baseUrl/api/files/$id/content${download ? '?download=1' : ''}';

  dynamic unwrap(Response r, {bool auth = true}) {
    if (r.statusCode != null && r.statusCode! >= 200 && r.statusCode! < 300)
      return r.data;
    final d = r.data;
    final msg = d is Map && d['error'] is String
        ? d['error'] as String
        : 'Request failed (${r.statusCode})';
    if (r.statusCode == 401 && auth) onUnauthorized?.call();
    throw ApiException(r.statusCode ?? 0, msg);
  }

  Future<dynamic> _req(
    String method,
    String path, {
    Object? body,
    Map<String, dynamic>? query,
    bool auth = true,
  }) async {
    try {
      final r = await dio.request(
        path,
        data: body,
        queryParameters: query,
        options: Options(method: method),
      );
      return unwrap(r, auth: auth);
    } on DioException catch (e) {
      throw ApiException(0, _netMessage(e));
    }
  }

  String _netMessage(DioException e) => switch (e.type) {
    DioExceptionType.connectionTimeout ||
    DioExceptionType.sendTimeout ||
    DioExceptionType.receiveTimeout => 'The server took too long to answer',
    DioExceptionType.cancel => 'Canceled',
    _ => 'Cannot reach the server. Check the address and your connection.',
  };

  /* ---------- connection & auth ---------- */
  Future<void> health() async => _req('GET', '/health', auth: false);
  Future<bool> setupRequired() async =>
      (await _req('GET', '/auth/status', auth: false))['setupRequired'] == true;

  /// Returns the user, or null when a 2FA code is still needed.
  Future<AppUser?> login(
    String username,
    String password, {
    String? code,
  }) async {
    final r = await _req(
      'POST',
      '/auth/login',
      body: {
        'username': username,
        'password': password,
        if (code != null && code.isNotEmpty) 'code': code,
      },
      auth: false,
    );
    if (r['needTotp'] == true) return null;
    return AppUser.fromJson(r['user'] as Map<String, dynamic>);
  }

  Future<AppUser> setup(String token, String username, String password) async {
    final r = await _req(
      'POST',
      '/auth/setup',
      body: {'setupToken': token, 'username': username, 'password': password},
      auth: false,
    );
    return AppUser.fromJson(r['user'] as Map<String, dynamic>);
  }

  Future<AppUser> me() async => AppUser.fromJson(
    (await _req('GET', '/auth/me'))['user'] as Map<String, dynamic>,
  );
  Future<void> logout() async {
    try {
      await _req('POST', '/auth/logout', body: <String, dynamic>{});
    } catch (_) {
      /* session may already be gone */
    }
  }

  Future<Usage> usage() async {
    final r = await _req('GET', '/account/usage');
    final by = <String, int>{}, files = <String, int>{};
    for (final e in (r['byCategory'] as List)) {
      by[e['category'] as String] = (e['bytes'] as num?)?.toInt() ?? 0;
      files[e['category'] as String] = (e['files'] as num?)?.toInt() ?? 0;
    }
    final p = r['pending'] as Map?;
    return Usage(
      (r['used'] as num).toInt(),
      (r['quota'] as num).toInt(),
      by,
      (p?['count'] as num?)?.toInt() ?? 0,
      (p?['bytes'] as num?)?.toInt() ?? 0,
      files,
    );
  }

  Future<void> clearUnfinishedUploads() => _req('DELETE', '/uploads');

  /* ---------- files ---------- */
  Future<ListResult> list({
    String view = 'files',
    String? parent,
    String? q,
    String sort = 'name',
    String order = 'asc',
    int limit = 200,
    int offset = 0,
    bool foldersOnly = false,
  }) async {
    final r = await _req(
      'GET',
      '/list',
      query: {
        'view': view,
        if (parent != null) 'parent': parent,
        if (q != null && q.isNotEmpty) 'q': q,
        'sort': sort,
        'order': order,
        'limit': limit,
        'offset': offset,
        if (foldersOnly) 'foldersOnly': '1',
      },
    );
    return ListResult(
      [
        for (final j in r['items'] as List)
          FileNode.fromJson(j as Map<String, dynamic>),
      ],
      [
        for (final c in (r['path'] as List? ?? const []))
          Crumb(c['id'] as String, c['name'] as String),
      ],
      (r['total'] as num?)?.toInt() ?? 0,
    );
  }

  Future<void> createFolder(String name, String? parentId) =>
      _req('POST', '/folders', body: {'name': name, 'parentId': parentId});
  Future<void> rename(String id, String name) =>
      _req('PATCH', '/nodes/$id', body: {'name': name});
  Future<void> setStarred(String id, bool v) =>
      _req('PATCH', '/nodes/$id', body: {'starred': v});
  Future<void> move(List<String> ids, String? parentId) =>
      _req('POST', '/nodes/move', body: {'ids': ids, 'parentId': parentId});
  Future<void> trash(List<String> ids) =>
      _req('POST', '/nodes/trash', body: {'ids': ids});
  Future<void> restore(List<String> ids) =>
      _req('POST', '/nodes/restore', body: {'ids': ids});
  Future<void> deleteForever(List<String> ids) =>
      _req('POST', '/nodes/delete', body: {'ids': ids});
  Future<void> emptyTrash() =>
      _req('POST', '/trash/empty', body: <String, dynamic>{});
  Future<int> purgingJobs() async =>
      ((await _req('GET', '/jobs'))['purging'] as num?)?.toInt() ?? 0;

  /// Creates a public link and returns its full URL.
  Future<String> createShare(
    String nodeId, {
    String? password,
    int? expiresInHours,
    int? maxDownloads,
  }) async {
    final r = await _req(
      'POST',
      '/shares',
      body: {
        'nodeId': nodeId,
        if (password != null && password.isNotEmpty) 'password': password,
        if (expiresInHours != null) 'expiresInHours': expiresInHours,
        if (maxDownloads != null) 'maxDownloads': maxDownloads,
      },
    );
    return shareUrl(r['token'] as String);
  }

  String shareUrl(String token) => '$baseUrl/s/$token';

  Future<List<Map<String, dynamic>>> shares() async => [
    for (final s in (await _req('GET', '/shares'))['shares'] as List)
      Map<String, dynamic>.from(s as Map),
  ];
  Future<void> revokeShare(String id) => _req('DELETE', '/shares/$id');

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) =>
      _req('GET', path, query: query);
  Future<dynamic> patch(String path, Object body) =>
      _req('PATCH', path, body: body);

  Future<void> downloadZip(List<String> ids, String savePath) async {
    final r = await dio.download(
      '/zip',
      savePath,
      queryParameters: {'ids': ids.join(',')},
    );
    if (r.statusCode == null || r.statusCode! >= 300)
      throw ApiException(
        r.statusCode ?? 0,
        'Download failed (${r.statusCode})',
      );
  }

  Future<void> download(
    String id,
    String savePath, {
    void Function(int, int)? onProgress,
    CancelToken? cancel,
  }) async {
    final r = await dio.download(
      '/files/$id/content',
      savePath,
      queryParameters: {'download': '1'},
      onReceiveProgress: onProgress,
      cancelToken: cancel,
    );
    if (r.statusCode == null || r.statusCode! >= 300)
      throw ApiException(
        r.statusCode ?? 0,
        'Download failed (${r.statusCode})',
      );
  }

  Future<List<int>> fetchBytes(
    String id, {
    void Function(int, int)? onProgress,
    CancelToken? cancel,
  }) async {
    final r = await dio.get<List<int>>(
      '/files/$id/content',
      onReceiveProgress: onProgress,
      cancelToken: cancel,
      options: Options(responseType: ResponseType.bytes),
    );
    if (r.statusCode == null || r.statusCode! >= 300)
      throw ApiException(
        r.statusCode ?? 0,
        'Could not load file (${r.statusCode})',
      );
    return r.data ?? const [];
  }

  /* ---------- uploads (used by UploadQueue) ---------- */
  Future<dynamic> post(
    String path, {
    Object? body,
    Map<String, dynamic>? query,
  }) => _req('POST', path, body: body, query: query);
  Future<dynamic> delete(String path) => _req('DELETE', path);
}
