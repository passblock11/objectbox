import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'api.dart';
import 'models.dart';
import 'uploads.dart';

/// Where the next upload / new folder goes (set by the Files page, read by the shell's "+" menu).
class Target {
  String? parentId;
  bool canUpload = false;
  final ValueNotifier<int> newFolder = ValueNotifier(0);
}

class AppState extends ChangeNotifier {
  final target = Target();

  /// Opens the user's drive on this view (files, recent, starred, shared, trash, cat:x); set by the drawer.
  String view = 'files';
  String page = 'drive'; // drive | settings | admin
  String q = '';
  void go({String page = 'drive', String view = 'files', String q = ''}) {
    this.page = page;
    this.view = view;
    this.q = q;
    notifyListeners();
  }

  final _store = const FlutterSecureStorage();
  String? serverUrl;
  AppUser? user;
  ThemeMode themeMode = ThemeMode.system;
  bool ready = false;
  late ApiClient api;
  late UploadQueue uploads;

  ApiClient _make(String url, String? sid) => ApiClient(
    url,
    sid: sid,
    onSession: (s) {
      if (s == null) {
        _store.delete(key: 'sid');
      } else {
        _store.write(key: 'sid', value: s);
      }
    },
    onUnauthorized: () {
      if (user != null) {
        user = null;
        notifyListeners();
      }
    },
  );

  Future<void> init() async {
    final p = await SharedPreferences.getInstance();
    themeMode = ThemeMode.values[(p.getInt('theme') ?? 0).clamp(0, 2)];
    serverUrl = await _store.read(key: 'server');
    if (serverUrl != null) {
      api = _make(serverUrl!, await _store.read(key: 'sid'));
      uploads = UploadQueue(api);
      try {
        user = await api.me();
      } catch (_) {
        /* offline or logged out: show login */
      }
      if (user != null) uploads.restore();
    } else {
      api = _make('http://localhost', null);
      uploads = UploadQueue(api);
    }
    ready = true;
    notifyListeners();
  }

  Future<void> setServer(String url) async {
    var u = url.trim();
    if (!u.startsWith('http://') && !u.startsWith('https://')) u = 'http://$u';
    u = u.replaceAll(RegExp(r'/+$'), '');
    final probe = ApiClient(u);
    await probe.health(); // throws if unreachable
    await _store.write(key: 'server', value: u);
    await _store.delete(key: 'sid');
    serverUrl = u;
    user = null;
    api = _make(u, null);
    uploads.api = api;
    notifyListeners();
  }

  Future<bool> login(String name, String pass, {String? code}) async {
    final u = await api.login(name, pass, code: code);
    if (u == null) return false;
    user = u;
    uploads.restore();
    notifyListeners();
    return true;
  }

  Future<void> setup(String token, String name, String pass) async {
    user = await api.setup(token, name, pass);
    notifyListeners();
  }

  Future<void> logout() async {
    await uploads.cancelAll();
    await api.logout();
    await _store.delete(key: 'sid');
    user = null;
    page = 'drive';
    view = 'files';
    q = '';
    notifyListeners();
  }

  Future<void> changeServer() async {
    await logout();
    await _store.delete(key: 'server');
    serverUrl = null;
    notifyListeners();
  }

  Future<void> refreshUser() async {
    try {
      user = await api.me();
      notifyListeners();
    } catch (_) {}
  }

  Future<void> setTheme(ThemeMode m) async {
    themeMode = m;
    (await SharedPreferences.getInstance()).setInt('theme', m.index);
    notifyListeners();
  }
}
