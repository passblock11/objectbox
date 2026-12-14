import 'dart:io';
import 'dart:async';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../core/app_state.dart';
import '../core/format.dart';
import '../core/models.dart';
import 'admin_page.dart';
import 'drive_page.dart';
import 'kit.dart';
import 'settings_page.dart';
import 'theme.dart';
import 'upload_tray.dart';

class Shell extends StatefulWidget {
  const Shell({super.key, required this.state});
  final AppState state;
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  final scaffold = GlobalKey<ScaffoldState>();
  final search = TextEditingController();
  Usage? usage;
  int purging = 0;
  Timer? _jobs, _usageDebounce;
  bool newMenu = false;

  AppState get s => widget.state;

  @override
  void initState() {
    super.initState();
    s.addListener(_onNav);
    s.uploads.finished.addListener(_soonUsage);
    loadUsage();
    checkJobs();
  }

  @override
  void dispose() {
    s.removeListener(_onNav);
    s.uploads.finished.removeListener(_soonUsage);
    _jobs?.cancel();
    _usageDebounce?.cancel();
    super.dispose();
  }

  void _onNav() {
    if (mounted) {
      setState(() {});
      loadUsage();
      checkJobs();
    }
  }

  void _soonUsage() {
    _usageDebounce?.cancel();
    _usageDebounce = Timer(const Duration(seconds: 3), loadUsage);
  }

  Future<void> loadUsage() async {
    try {
      final u = await s.api.usage();
      if (mounted) setState(() => usage = u);
    } catch (_) {}
  }

  Future<void> checkJobs() async {
    try {
      final n = await s.api.purgingJobs();
      if (!mounted) return;
      setState(() => purging = n);
      _jobs?.cancel();
      if (n > 0) _jobs = Timer(const Duration(milliseconds: 2500), checkJobs);
    } catch (_) {}
  }

  /* ---------- uploads ---------- */
  Future<void> pickFiles() async {
    if (!s.target.canUpload) {
      toast(context, 'Opening My Files — pick again to upload into a folder.');
      s.go();
      return;
    }
    final r = await FilePicker.pickFiles();
    final files = [
      for (final f in r)
        if (f.path != null) (File(f.path!), <String>[]),
    ];
    if (files.isEmpty) return;
    s.uploads.add(files, s.target.parentId);
    if (mounted)
      toast(
        context,
        '${files.length} file${files.length > 1 ? 's' : ''} queued',
      );
  }

  Future<void> pickFolder() async {
    if (!s.target.canUpload) {
      s.go();
      return;
    }
    final dir = await FilePicker.getDirectoryPath();
    if (dir == null) return;
    final root = Directory(dir);
    final base = root.path.split('/').last;
    final out = <(File, List<String>)>[];
    try {
      await for (final e in root.list(recursive: true, followLinks: false)) {
        if (e is File) {
          final rel = e.path.substring(root.path.length + 1).split('/');
          out.add((e, [base, ...rel.sublist(0, rel.length - 1)]));
        }
      }
    } catch (_) {
      if (mounted)
        toast(
          context,
          'Android blocked access to that folder. Pick a folder inside Download, DCIM or Documents.',
          err: true,
        );
      return;
    }
    if (out.isEmpty) {
      if (mounted) toast(context, 'That folder has no files.');
      return;
    }
    s.uploads.add(out, s.target.parentId);
    if (mounted) toast(context, '${out.length} files queued');
  }

  void newFolder() {
    s.go();
    Future.delayed(
      const Duration(milliseconds: 80),
      () => s.target.newFolder.value++,
    );
  }

  void openNewSheet() {
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.transparent,
      barrierColor: Colors.black.withValues(alpha: .3),
      builder: (ctx) {
        final t = Tk.of(ctx);
        Widget row(
          IconData i,
          String l,
          String sub,
          List<Color> g,
          VoidCallback f,
        ) => InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: () {
            Navigator.pop(ctx);
            f();
          },
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      colors: g,
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Icon(i, color: Colors.white, size: 21),
                ),
                const SizedBox(width: 14),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l,
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 15,
                      ),
                    ),
                    Text(
                      sub,
                      style: TextStyle(fontSize: 12, color: t.tint(.45)),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
        return SafeArea(
          child: Container(
            margin: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: t.solid,
              borderRadius: BorderRadius.circular(32),
              border: Border.all(color: t.strongBorder),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  margin: const EdgeInsets.only(top: 2, bottom: 8),
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: t.tint(.2),
                    borderRadius: BorderRadius.circular(9),
                  ),
                ),
                row(
                  Icons.upload_rounded,
                  'Upload files',
                  'Photos, videos, anything',
                  const [Color(0xFF22D3EE), Color(0xFF6366F1)],
                  pickFiles,
                ),
                row(
                  Icons.drive_folder_upload_rounded,
                  'Upload folder',
                  'Keeps the structure',
                  const [Color(0xFFFBBF24), Color(0xFFF97316)],
                  pickFolder,
                ),
                row(
                  Icons.create_new_folder_rounded,
                  'New folder',
                  'Stay organised',
                  const [Color(0xFF38BDF8), Color(0xFF3B82F6)],
                  newFolder,
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  /* ---------- UI ---------- */
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final user = s.user!;
    final Widget body = switch (s.page) {
      'settings' => SettingsPage(state: s, onUsage: loadUsage),
      'admin' => AdminPage(state: s),
      _ => DrivePage(
        key: ValueKey('${s.view}|${s.q}'),
        state: s,
        view: s.view,
        q: s.q,
        onChanged: () {
          loadUsage();
          checkJobs();
        },
      ),
    };
    return PopScope(
      canPop: s.page == 'drive' && s.view == 'files' && s.q.isEmpty,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) s.go();
      },
      child: Scaffold(
        key: scaffold,
        drawer: Drawer(
          width: 300,
          backgroundColor: t.dark ? const Color(0xFF0A142A) : Colors.white,
          shape: const RoundedRectangleBorder(),
          child: SafeArea(child: _sidebar(context)),
        ),
        body: SafeArea(
          bottom: false,
          child: Stack(
            children: [
              Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(14, 10, 14, 8),
                    child: Row(
                      children: [
                        Btn(
                          icon: Icons.menu_rounded,
                          onTap: () => scaffold.currentState?.openDrawer(),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: SizedBox(
                            height: 44,
                            child: TextField(
                              controller: search,
                              textInputAction: TextInputAction.search,
                              onSubmitted: (v) => s.go(q: v.trim()),
                              style: TextStyle(fontSize: 14.5, color: t.text),
                              decoration: InputDecoration(
                                hintText: 'Search everything…',
                                hintStyle: TextStyle(color: t.placeholder),
                                prefixIcon: Icon(
                                  Icons.search_rounded,
                                  size: 18,
                                  color: t.tint(.35),
                                ),
                                filled: true,
                                fillColor: t.input,
                                contentPadding: EdgeInsets.zero,
                                border: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: BorderSide(color: t.line),
                                ),
                                enabledBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: BorderSide(color: t.line),
                                ),
                                focusedBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: const BorderSide(
                                    color: Color(0xFF0EA5E9),
                                    width: 1.6,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Btn(
                          icon: t.dark
                              ? Icons.light_mode_rounded
                              : Icons.dark_mode_rounded,
                          onTap: () => s.setTheme(
                            t.dark ? ThemeMode.light : ThemeMode.dark,
                          ),
                        ),
                        const SizedBox(width: 8),
                        GestureDetector(
                          onTap: () => _accountSheet(context),
                          child: Container(
                            width: 42,
                            height: 42,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              gradient: Tk.grad,
                              borderRadius: BorderRadius.circular(15),
                            ),
                            child: Text(
                              user.username.characters.first.toUpperCase(),
                              style: const TextStyle(
                                color: Colors.white,
                                fontWeight: FontWeight.w900,
                                fontSize: 15,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Expanded(child: body),
                ],
              ),
              Positioned(
                left: 12,
                right: 12,
                bottom: 12,
                child: UploadTray(queue: s.uploads),
              ),
              if (purging > 0)
                Positioned(
                  top: 6,
                  left: 0,
                  right: 0,
                  child: Center(
                    child: Glass(
                      strong: true,
                      radius: 99,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 9,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Spin(size: 14),
                          const SizedBox(width: 8),
                          Text(
                            'Erasing $purging file${purging == 1 ? '' : 's'} from disk… you can keep working',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        bottomNavigationBar: _tabBar(context),
      ),
    );
  }

  void _accountSheet(BuildContext context) {
    final u = s.user!;
    showSheet(
      context,
      title: u.username,
      body: (ctx) {
        final t = Tk.of(ctx);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              '${u.role.toUpperCase()} · ${s.serverUrl}',
              style: TextStyle(
                fontSize: 12,
                color: t.tint(.5),
                letterSpacing: .6,
              ),
            ),
            const SizedBox(height: 16),
            Btn(
              label: 'Settings',
              icon: Icons.settings_rounded,
              expand: true,
              onTap: () {
                Navigator.pop(ctx);
                s.go(page: 'settings');
              },
            ),
            const SizedBox(height: 8),
            Btn(
              label: 'Sign out',
              icon: Icons.logout_rounded,
              danger: true,
              expand: true,
              onTap: () {
                Navigator.pop(ctx);
                s.logout();
              },
            ),
          ],
        );
      },
    );
  }

  Widget _tabBar(BuildContext context) {
    final t = Tk.of(context);
    final onDrive = s.page == 'drive' && s.q.isEmpty;
    Widget tab(IconData i, String l, bool active, VoidCallback f) => Expanded(
      child: InkWell(
        onTap: f,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(i, size: 24, color: active ? t.cyan : t.tint(.45)),
              const SizedBox(height: 2),
              Text(
                l,
                style: TextStyle(
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                  color: active ? t.text : t.tint(.45),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    return Container(
      decoration: BoxDecoration(
        color: t.glassStrong.withValues(alpha: t.dark ? .95 : .96),
        border: Border(top: BorderSide(color: t.strongBorder)),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 62,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              tab(
                Icons.storage_rounded,
                'Files',
                onDrive && s.view == 'files',
                () => s.go(),
              ),
              tab(
                Icons.schedule_rounded,
                'Recent',
                onDrive && s.view == 'recent',
                () => s.go(view: 'recent'),
              ),
              Expanded(
                child: Transform.translate(
                  offset: const Offset(0, -16),
                  child: Center(
                    child: GestureDetector(
                      onTap: openNewSheet,
                      child: Container(
                        width: 56,
                        height: 56,
                        decoration: BoxDecoration(
                          gradient: Tk.grad,
                          shape: BoxShape.circle,
                          border: Border.all(color: t.ink, width: 4),
                          boxShadow: [
                            BoxShadow(
                              color: const Color(
                                0xFF22D3EE,
                              ).withValues(alpha: .4),
                              blurRadius: 18,
                              offset: const Offset(0, 8),
                            ),
                          ],
                        ),
                        child: const Icon(
                          Icons.add_rounded,
                          color: Colors.white,
                          size: 30,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              tab(
                Icons.star_rounded,
                'Starred',
                onDrive && s.view == 'starred',
                () => s.go(view: 'starred'),
              ),
              tab(
                Icons.menu_rounded,
                'More',
                false,
                () => scaffold.currentState?.openDrawer(),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _sidebar(BuildContext context) {
    final t = Tk.of(context);
    final u = s.user!;
    Widget item(
      IconData icon,
      String label,
      bool active,
      VoidCallback f, {
      Color? tint,
    }) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 1),
      child: Material(
        color: active ? t.tint(.1) : Colors.transparent,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: () {
            Navigator.pop(context);
            f();
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
            child: Row(
              children: [
                Icon(
                  icon,
                  size: 19,
                  color: active ? t.cyan : (tint ?? t.tint(.4)),
                ),
                const SizedBox(width: 12),
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: active ? t.text : t.tint(.65),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    Widget head(String l) => Padding(
      padding: const EdgeInsets.fromLTRB(12, 18, 12, 6),
      child: Text(
        l.toUpperCase(),
        style: TextStyle(
          fontSize: 10,
          fontWeight: FontWeight.w800,
          letterSpacing: 1.4,
          color: t.tint(.3),
        ),
      ),
    );
    final d = s.page == 'drive' && s.q.isEmpty;
    final pct = usage != null && usage!.quota > 0
        ? usage!.used / usage!.quota
        : 0.0;
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(11),
                child: Image.asset('assets/logo.png', width: 36, height: 36),
              ),
              const SizedBox(width: 10),
              const Expanded(
                child: Text(
                  'ObjectBox',
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -.4,
                  ),
                ),
              ),
              Btn(
                icon: Icons.close_rounded,
                small: true,
                onTap: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Btn(
            label: 'New',
            icon: Icons.add_rounded,
            primary: true,
            expand: true,
            onTap: () {
              Navigator.pop(context);
              openNewSheet();
            },
          ),
          const SizedBox(height: 8),
          Expanded(
            child: ListView(
              padding: EdgeInsets.zero,
              children: [
                item(
                  Icons.storage_rounded,
                  'My Files',
                  d && s.view == 'files',
                  () => s.go(),
                ),
                item(
                  Icons.schedule_rounded,
                  'Recent',
                  d && s.view == 'recent',
                  () => s.go(view: 'recent'),
                ),
                item(
                  Icons.star_rounded,
                  'Starred',
                  d && s.view == 'starred',
                  () => s.go(view: 'starred'),
                ),
                item(
                  Icons.share_rounded,
                  'Shared links',
                  d && s.view == 'shared',
                  () => s.go(view: 'shared'),
                ),
                head('Categories'),
                for (final c in cats)
                  item(
                    c.icon,
                    c.label,
                    d && s.view == 'cat:${c.id}',
                    () => s.go(view: 'cat:${c.id}'),
                    tint: t.dark ? c.textDark : c.text,
                  ),
                head('Manage'),
                item(
                  Icons.delete_rounded,
                  'Trash',
                  d && s.view == 'trash',
                  () => s.go(view: 'trash'),
                ),
                item(
                  Icons.settings_rounded,
                  'Settings',
                  s.page == 'settings',
                  () => s.go(page: 'settings'),
                ),
                if (u.isAdmin)
                  item(
                    Icons.shield_rounded,
                    'Admin',
                    s.page == 'admin',
                    () => s.go(page: 'admin'),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Glass(
            radius: 18,
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'Storage',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: t.tint(.7),
                      ),
                    ),
                    Text(
                      usage == null
                          ? '…'
                          : (usage!.quota > 0
                                ? '${(pct * 100).round()}%'
                                : 'Unlimited'),
                      style: TextStyle(fontSize: 12, color: t.tint(.45)),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Bar(
                  usage == null
                      ? 0
                      : (usage!.quota > 0
                            ? pct
                            : (usage!.used / (1 << 40)).clamp(0, 1).toDouble()),
                ),
                const SizedBox(height: 8),
                Text(
                  usage == null
                      ? ' '
                      : '${bytesLabel(usage!.used)}${usage!.quota > 0 ? ' of ${bytesLabel(usage!.quota)}' : ' used'}',
                  style: TextStyle(fontSize: 12, color: t.tint(.55)),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
