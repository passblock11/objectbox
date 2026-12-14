import 'dart:async';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/api.dart';
import '../core/app_state.dart';
import '../core/format.dart';
import '../core/models.dart';
import 'dialogs.dart';
import 'kit.dart';
import 'preview_screen.dart';
import 'theme.dart';

const _titles = {
  'recent': ('Recent', 'Your latest uploads, freshest first.'),
  'starred': ('Starred', 'The VIPs of your drive.'),
  'shared': ('Shared links', 'Everything you have a link out for.'),
  'trash': ('Trash', 'Gone-ish. Items are purged automatically after 30 days.'),
};
const _empty = {
  'files': (
    'Nothing here. Suspiciously clean.',
    'Use the + button to upload files or make a folder.',
  ),
  'recent': ('No uploads yet', 'Upload something to get started.'),
  'starred': ('No favorites', 'Star things and they will show up here.'),
  'shared': ('No active share links', 'Open a file → Share to create one.'),
  'trash': ('Trash is empty', 'Spotless. Marie Kondo would weep.'),
  'search': (
    'No matches',
    'Try a different word — or a less embarrassing one.',
  ),
  'cat': (
    'Nothing in this category yet',
    'Files are sorted here automatically by type.',
  ),
};

class DrivePage extends StatefulWidget {
  const DrivePage({
    super.key,
    required this.state,
    required this.view,
    required this.q,
    required this.onChanged,
  });
  final AppState state;
  final String view, q;
  final VoidCallback onChanged;
  @override
  State<DrivePage> createState() => _DrivePageState();
}

class _DrivePageState extends State<DrivePage> {
  ApiClient get api => widget.state.api;
  final items = <FileNode>[];
  final selected = <String>{};
  final scroll = ScrollController();
  List<Crumb> path = [];
  String? folder;
  int total = 0;
  bool loading = true, grid = true, selectMode = false, selectingAll = false;
  String sort = 'name', order = 'asc';
  String? error;
  int _gen = 0;

  bool get trash => widget.view == 'trash';
  bool get isFiles => widget.view == 'files' && widget.q.isEmpty;

  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) {
      if (mounted)
        setState(() => grid = p.getString('objectbox:layout') != 'list');
    });
    if (widget.view == 'recent') {
      sort = 'updated';
      order = 'desc';
    }
    _target();
    load();
    scroll.addListener(() {
      if (scroll.position.pixels > scroll.position.maxScrollExtent - 700 &&
          !loading &&
          items.length < total)
        more();
    });
    widget.state.uploads.finished.addListener(_onUploaded);
    widget.state.target.newFolder.addListener(_newFolderEvent);
  }

  @override
  void dispose() {
    widget.state.uploads.finished.removeListener(_onUploaded);
    widget.state.target.newFolder.removeListener(_newFolderEvent);
    widget.state.target.canUpload = false;
    scroll.dispose();
    super.dispose();
  }

  void _target() {
    widget.state.target.parentId = folder;
    widget.state.target.canUpload = isFiles;
  }

  void _onUploaded() {
    if (!isFiles) return;
    final g = ++_gen;
    Future.delayed(const Duration(milliseconds: 900), () {
      if (mounted && g == _gen) load(quiet: true);
    });
  }

  void _newFolderEvent() {
    if (isFiles) newFolder();
  }

  Future<void> load({bool quiet = false}) async {
    if (!quiet) setState(() => loading = true);
    try {
      final r = await api.list(
        view: widget.view,
        parent: isFiles ? folder : null,
        q: widget.q,
        sort: sort,
        order: order,
        limit: quiet ? (items.length < 300 ? 300 : items.length) : 300,
      );
      if (!mounted) return;
      setState(() {
        items
          ..clear()
          ..addAll(r.items);
        path = r.path;
        total = r.total;
        error = null;
        selected.removeWhere((id) => !items.any((n) => n.id == id));
        if (selected.isEmpty && selectMode && !quiet) selectMode = false;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
    if (mounted) setState(() => loading = false);
  }

  Future<void> more() async {
    setState(() => loading = true);
    try {
      final r = await api.list(
        view: widget.view,
        parent: isFiles ? folder : null,
        q: widget.q,
        sort: sort,
        order: order,
        offset: items.length,
      );
      if (mounted) setState(() => items.addAll(r.items));
    } catch (_) {}
    if (mounted) setState(() => loading = false);
  }

  void cd(String? id) {
    folder = id;
    selected.clear();
    selectMode = false;
    _target();
    load();
  }

  Future<void> run(Future<void> Function() f, [String? ok]) async {
    try {
      await f();
      if (ok != null && mounted) toast(context, ok);
    } on ApiException catch (e) {
      if (mounted) toast(context, e.message, err: true);
    }
    selected.clear();
    selectMode = false;
    await load(quiet: true);
    widget.onChanged();
  }

  void tap(FileNode n) {
    if (selectMode) return toggle(n);
    if (n.isFolder) {
      if (trash) return;
      cd(n.id);
    } else {
      final files = items.where((e) => !e.isFolder).toList();
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => PreviewScreen(
            api: api,
            files: files,
            index: files
                .indexWhere((e) => e.id == n.id)
                .clamp(0, files.length - 1),
            onShare: (f) =>
                shareSheet(context, api, f, onChanged: _reloadShared),
            onDownload: (f) => download([f]),
          ),
        ),
      );
    }
  }

  void _reloadShared() {
    if (widget.view == 'shared') load(quiet: true);
  }

  void toggle(FileNode n) => setState(() {
    selectMode = true;
    selected.contains(n.id) ? selected.remove(n.id) : selected.add(n.id);
    if (selected.isEmpty) selectMode = false;
  });

  Future<void> selectAll() async {
    setState(() => selectingAll = true);
    try {
      final ids = <String>{...items.map((e) => e.id)};
      while (ids.length < total && ids.length < 100000) {
        final r = await api.list(
          view: widget.view,
          parent: isFiles ? folder : null,
          q: widget.q,
          sort: sort,
          order: order,
          limit: 1000,
          offset: ids.length,
        );
        if (r.items.isEmpty) break;
        ids.addAll(r.items.map((e) => e.id));
      }
      if (mounted) setState(() => selected.addAll(ids));
    } catch (_) {}
    if (mounted) setState(() => selectingAll = false);
  }

  Future<void> download(List<FileNode> list) async {
    if (list.length > 150)
      return toast(
        context,
        'Too many items for one zip. Select a folder, or fewer than 150 items.',
      );
    toast(
      context,
      list.length == 1 && !list.first.isFolder
          ? 'Downloading ${list.first.name}…'
          : 'Preparing zip…',
    );
    try {
      final String p;
      if (list.length == 1 && !list.first.isFolder) {
        p = await downloadToTemp(api, list.first);
      } else {
        p = await downloadZipToTemp(
          api,
          list.map((e) => e.id).toList(),
          list.length == 1 ? list.first.name : 'ObjectBox',
        );
      }
      await SharePlus.instance.share(ShareParams(files: [XFile(p)]));
    } catch (_) {
      if (mounted) toast(context, 'Download failed', err: true);
    }
  }

  Future<void> newFolder() async {
    final name = await promptSheet(
      context,
      title: 'New folder',
      label: 'Folder name',
      initial: 'Untitled folder',
      confirm: 'Create',
    );
    if (name == null) return;
    run(() => api.createFolder(name, folder), 'Folder created');
  }

  Future<void> rename(FileNode n) async {
    final v = await promptSheet(
      context,
      title: 'Rename',
      label: 'New name',
      initial: n.name,
    );
    if (v != null && v != n.name) run(() => api.rename(n.id, v));
  }

  Future<void> move(List<String> ids) async {
    final dest = await pickFolderSheet(
      context,
      api,
      count: ids.length,
      exclude: ids,
    );
    if (dest == null) return;
    run(() => api.move(ids, dest.isEmpty ? null : dest), 'Moved');
  }

  Future<void> deleteForever(List<String> ids) async {
    if (await confirmSheet(
      context,
      title: 'Delete forever?',
      body:
          'This permanently erases ${ids.length} item${ids.length > 1 ? 's' : ''}. There is no undo.',
      confirm: 'Delete forever',
      danger: true,
    )) {
      run(() => api.deleteForever(ids), 'Erasing in the background…');
    }
  }

  void menu(FileNode n) {
    showSheet(
      context,
      title: n.name,
      body: (ctx) {
        final t = Tk.of(ctx);
        Widget tile(
          IconData i,
          String l,
          VoidCallback f, {
          bool danger = false,
        }) => ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(i, color: danger ? t.danger : t.tint(.7)),
          title: Text(
            l,
            style: TextStyle(
              fontWeight: FontWeight.w600,
              color: danger ? t.danger : t.text,
            ),
          ),
          onTap: () {
            Navigator.pop(ctx);
            f();
          },
        );
        return Column(
          children: [
            if (trash) ...[
              tile(
                Icons.restore_rounded,
                'Restore',
                () => run(() => api.restore([n.id]), 'Restored'),
              ),
              tile(
                Icons.delete_forever_rounded,
                'Delete forever',
                () => deleteForever([n.id]),
                danger: true,
              ),
            ] else ...[
              tile(
                n.isFolder
                    ? Icons.folder_open_rounded
                    : Icons.visibility_rounded,
                n.isFolder ? 'Open' : 'Preview',
                () => tap(n),
              ),
              tile(
                Icons.download_rounded,
                n.isFolder ? 'Download as zip' : 'Download',
                () => download([n]),
              ),
              if (!n.isFolder)
                tile(
                  Icons.share_rounded,
                  'Share link',
                  () => shareSheet(context, api, n, onChanged: _reloadShared),
                ),
              tile(
                n.starred ? Icons.star_rounded : Icons.star_outline_rounded,
                n.starred ? 'Remove star' : 'Add star',
                () => run(() => api.setStarred(n.id, !n.starred)),
              ),
              tile(Icons.edit_rounded, 'Rename', () => rename(n)),
              tile(Icons.drive_file_move_rounded, 'Move', () => move([n.id])),
              tile(
                Icons.delete_outline_rounded,
                'Move to trash',
                () => run(() => api.trash([n.id]), 'Moved to trash'),
                danger: true,
              ),
            ],
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final view = widget.view;
    final (title, sub) = widget.q.isNotEmpty
        ? ('Results for “${widget.q}”', '${items.length} found')
        : view.startsWith('cat:')
        ? (catOf(view.substring(4)).label, 'Auto-sorted by file type.')
        : (_titles[view] ?? ('My Files', ''));
    final kind = widget.q.isNotEmpty
        ? 'search'
        : (view.startsWith('cat:') ? 'cat' : view);
    final folderCount = items.where((e) => e.isFolder).length;
    final subtitle = isFiles
        ? '${total.toString()} item${total == 1 ? '' : 's'}${folderCount > 0 ? ' · $folderCount folder${folderCount > 1 ? 's' : ''}' : ''}'
        : sub;
    final canUp = isFiles && folder != null;

    return PopScope(
      canPop: !(selectMode || canUp),
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (selectMode) {
          setState(() {
            selected.clear();
            selectMode = false;
          });
        } else if (canUp) {
          cd(path.length > 1 ? path[path.length - 2].id : null);
        }
      },
      child: RefreshIndicator(
        onRefresh: () => load(quiet: true),
        child: CustomScrollView(
          controller: scroll,
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (isFiles)
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            _crumb(
                              t,
                              Icons.home_rounded,
                              'Home',
                              folder == null,
                              () => cd(null),
                            ),
                            for (final c in path) ...[
                              Icon(
                                Icons.chevron_right_rounded,
                                size: 16,
                                color: t.tint(.3),
                              ),
                              _crumb(
                                t,
                                null,
                                c.name,
                                c.id == folder,
                                () => cd(c.id),
                              ),
                            ],
                          ],
                        ),
                      )
                    else
                      GradText(title, size: 28),
                    if (isFiles)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: GradText(
                          path.isEmpty ? 'My Files' : path.last.name,
                          size: 28,
                        ),
                      ),
                    Padding(
                      padding: const EdgeInsets.only(top: 2, bottom: 10),
                      child: Text(
                        subtitle,
                        style: TextStyle(fontSize: 13, color: t.tint(.45)),
                      ),
                    ),
                    _toolbar(t),
                    if (trash && items.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 8),
                        child: Row(
                          children: [
                            Btn(
                              label: 'Empty trash',
                              icon: Icons.delete_sweep_rounded,
                              danger: true,
                              small: true,
                              onTap: () async {
                                if (await confirmSheet(
                                  context,
                                  title: 'Empty the trash?',
                                  body:
                                      'Everything in the trash is permanently erased.',
                                  confirm: 'Empty trash',
                                  danger: true,
                                ))
                                  run(
                                    api.emptyTrash,
                                    'Erasing in the background…',
                                  );
                              },
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ),
            if (error != null && items.isEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.all(40),
                  child: Center(
                    child: Text(error!, style: TextStyle(color: t.danger)),
                  ),
                ),
              )
            else if (loading && items.isEmpty)
              SliverToBoxAdapter(child: _skeleton(t))
            else if (items.isEmpty)
              SliverToBoxAdapter(
                child: _emptyState(t, _empty[kind] ?? _empty['files']!),
              )
            else if (grid)
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 200),
                sliver: SliverGrid.builder(
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    mainAxisSpacing: 12,
                    crossAxisSpacing: 12,
                    childAspectRatio: .86,
                  ),
                  itemCount: items.length,
                  itemBuilder: (_, i) => _gridCard(t, items[i]),
                ),
              )
            else
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 200),
                sliver: SliverToBoxAdapter(
                  child: Glass(
                    radius: 22,
                    child: Column(
                      children: [
                        for (var i = 0; i < items.length; i++)
                          _row(t, items[i], i == items.length - 1),
                      ],
                    ),
                  ),
                ),
              ),
            if (loading && items.isNotEmpty)
              const SliverToBoxAdapter(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Center(child: Spin()),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _crumb(
    Tk t,
    IconData? icon,
    String label,
    bool last,
    VoidCallback f,
  ) => InkWell(
    borderRadius: BorderRadius.circular(10),
    onTap: last ? null : f,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
      child: Row(
        children: [
          if (icon != null) Icon(icon, size: 15, color: last ? t.text : t.cyan),
          if (icon != null) const SizedBox(width: 4),
          Text(
            label,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: last ? t.text : t.cyan,
            ),
          ),
        ],
      ),
    ),
  );

  Widget _toolbar(Tk t) {
    if (selectMode) {
      return Glass(
        strong: true,
        radius: 20,
        padding: const EdgeInsets.all(10),
        child: Column(
          children: [
            Row(
              children: [
                Btn(
                  icon: Icons.close_rounded,
                  small: true,
                  onTap: () => setState(() {
                    selected.clear();
                    selectMode = false;
                  }),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '${selected.length} selected',
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
                Btn(
                  label: selected.length >= total && total > 0
                      ? 'All selected'
                      : 'Select all ($total)',
                  icon: Icons.select_all_rounded,
                  small: true,
                  busy: selectingAll,
                  onTap: selected.length >= total ? null : selectAll,
                ),
              ],
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  if (trash) ...[
                    Btn(
                      label: 'Restore',
                      icon: Icons.restore_rounded,
                      small: true,
                      onTap: () =>
                          run(() => api.restore(selected.toList()), 'Restored'),
                    ),
                    const SizedBox(width: 6),
                    Btn(
                      label: 'Delete forever',
                      icon: Icons.delete_forever_rounded,
                      small: true,
                      danger: true,
                      onTap: () => deleteForever(selected.toList()),
                    ),
                  ] else ...[
                    Btn(
                      label: 'Download',
                      icon: Icons.download_rounded,
                      small: true,
                      onTap: () => download(
                        items.where((e) => selected.contains(e.id)).toList(),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Btn(
                      label: 'Move',
                      icon: Icons.drive_file_move_rounded,
                      small: true,
                      onTap: () => move(selected.toList()),
                    ),
                    const SizedBox(width: 6),
                    Btn(
                      label: 'Trash',
                      icon: Icons.delete_outline_rounded,
                      small: true,
                      danger: true,
                      onTap: () => run(
                        () => api.trash(selected.toList()),
                        'Moved ${selected.length} to trash',
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      );
    }
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          if (isFiles) ...[
            Btn(
              label: 'New folder',
              icon: Icons.create_new_folder_rounded,
              small: true,
              onTap: newFolder,
            ),
            const SizedBox(width: 8),
          ],
          Btn(
            label: 'Select',
            icon: Icons.check_box_outlined,
            small: true,
            onTap: items.isEmpty
                ? null
                : () => setState(() => selectMode = true),
          ),
          const SizedBox(width: 8),
          if (widget.view != 'recent')
            PopupMenuButton<String>(
              color: t.solid,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
                side: BorderSide(color: t.strongBorder),
              ),
              onSelected: (v) {
                setState(() {
                  if (v == 'dir') {
                    order = order == 'asc' ? 'desc' : 'asc';
                  } else {
                    sort = v;
                  }
                });
                load();
              },
              itemBuilder: (_) => [
                for (final o in const [
                  ('name', 'Name'),
                  ('size', 'Size'),
                  ('updated', 'Modified'),
                ])
                  CheckedPopupMenuItem(
                    value: o.$1,
                    checked: sort == o.$1,
                    child: Text(o.$2),
                  ),
                const PopupMenuDivider(),
                PopupMenuItem(
                  value: 'dir',
                  child: Text(order == 'asc' ? 'Ascending ↑' : 'Descending ↓'),
                ),
              ],
              child: IgnorePointer(
                child: Btn(
                  label:
                      'Sort: ${sort == 'updated' ? 'Modified' : '${sort[0].toUpperCase()}${sort.substring(1)}'} ${order == 'asc' ? '↑' : '↓'}',
                  icon: Icons.sort_rounded,
                  small: true,
                  onTap: () {},
                ),
              ),
            ),
          const SizedBox(width: 8),
          Btn(
            icon: grid ? Icons.view_list_rounded : Icons.grid_view_rounded,
            small: true,
            onTap: () async {
              setState(() => grid = !grid);
              (await SharedPreferences.getInstance()).setString(
                'objectbox:layout',
                grid ? 'grid' : 'list',
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _emptyState(Tk t, (String, String) e) => Padding(
    padding: const EdgeInsets.fromLTRB(30, 60, 30, 0),
    child: Column(
      children: [
        Icon(
          trash ? Icons.delete_outline_rounded : Icons.folder_open_rounded,
          size: 60,
          color: t.tint(.25),
        ),
        const SizedBox(height: 14),
        Text(
          e.$1,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        Text(
          e.$2,
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 13.5, color: t.tint(.5)),
        ),
      ],
    ),
  );

  Widget _skeleton(Tk t) => Padding(
    padding: const EdgeInsets.all(16),
    child: GridView.count(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      crossAxisCount: 2,
      mainAxisSpacing: 12,
      crossAxisSpacing: 12,
      childAspectRatio: .86,
      children: [
        for (var i = 0; i < 6; i++)
          Container(
            decoration: BoxDecoration(
              color: t.tint(.06),
              borderRadius: BorderRadius.circular(20),
            ),
          ),
      ],
    ),
  );

  Widget _thumb(FileNode n, double h, {double? w, double radius = 0}) {
    final fallback = NodeIcon(folder: false, category: n.category, size: 56);
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: CachedNetworkImage(
        imageUrl: api.thumbUrl(n.id),
        httpHeaders: api.authHeaders,
        width: w ?? double.infinity,
        height: h,
        fit: BoxFit.cover,
        memCacheWidth: 400,
        errorWidget: (_, _, _) => Center(child: fallback),
        placeholder: (_, _) => Container(color: Tk.of(context).tint(.05)),
      ),
    );
  }

  Widget _gridCard(Tk t, FileNode n) {
    final sel = selected.contains(n.id);
    final c = catOf(n.category);
    final ext = n.name.contains('.') ? n.name.split('.').last : c.label;
    Widget checkbox() => GestureDetector(
      onTap: () => toggle(n),
      child: Container(
        width: 26,
        height: 26,
        decoration: BoxDecoration(
          gradient: sel ? Tk.grad : null,
          color: sel ? null : Colors.white.withValues(alpha: .85),
          shape: BoxShape.circle,
          border: Border.all(
            color: sel ? Colors.transparent : const Color(0x9994A3B8),
          ),
        ),
        child: sel
            ? const Icon(Icons.check_rounded, size: 16, color: Colors.white)
            : null,
      ),
    );
    Widget star() => GestureDetector(
      onTap: () => run(() => api.setStarred(n.id, !n.starred)),
      child: Container(
        width: 28,
        height: 28,
        decoration: BoxDecoration(
          color: Colors.white.withValues(alpha: .88),
          shape: BoxShape.circle,
        ),
        child: Icon(
          n.starred ? Icons.star_rounded : Icons.star_outline_rounded,
          size: 16,
          color: n.starred ? const Color(0xFFD97706) : const Color(0xFF64748B),
        ),
      ),
    );
    final info = Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: n.isFolder
                ? CrossAxisAlignment.center
                : CrossAxisAlignment.start,
            children: [
              Text(
                n.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Text(
                '${n.isFolder ? '' : '${bytesLabel(n.size)} · '}${agoLabel(n.updatedAt)}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 11, color: t.tint(.45)),
              ),
            ],
          ),
        ),
        if (!n.isFolder)
          InkWell(
            onTap: () => menu(n),
            borderRadius: BorderRadius.circular(10),
            child: Padding(
              padding: const EdgeInsets.all(4),
              child: Icon(
                Icons.more_horiz_rounded,
                size: 20,
                color: t.tint(.6),
              ),
            ),
          ),
      ],
    );

    if (n.isFolder) {
      return GestureDetector(
        onTap: () => tap(n),
        onLongPress: () => toggle(n),
        child: Container(
          padding: const EdgeInsets.all(6),
          decoration: BoxDecoration(
            color: sel
                ? const Color(0xFF06B6D4).withValues(alpha: .15)
                : Colors.transparent,
            borderRadius: BorderRadius.circular(18),
            border: sel
                ? Border.all(
                    color: const Color(0xFF22D3EE).withValues(alpha: .5),
                    width: 2,
                  )
                : null,
          ),
          child: Column(
            children: [
              Expanded(
                child: Stack(
                  children: [
                    const Center(child: FolderArt(size: 78)),
                    if (selectMode)
                      Positioned(left: 2, top: 2, child: checkbox()),
                    Positioned(
                      right: 0,
                      top: 0,
                      child: InkWell(
                        onTap: () => menu(n),
                        borderRadius: BorderRadius.circular(10),
                        child: Padding(
                          padding: const EdgeInsets.all(4),
                          child: Icon(
                            Icons.more_horiz_rounded,
                            size: 20,
                            color: t.tint(.6),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              Text(
                n.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Text(
                agoLabel(n.updatedAt),
                style: TextStyle(fontSize: 11, color: t.tint(.45)),
              ),
            ],
          ),
        ),
      );
    }
    return GestureDetector(
      onTap: () => tap(n),
      onLongPress: () => toggle(n),
      child: Glass(
        radius: 20,
        border: sel ? const Color(0xFF22D3EE) : null,
        color: sel ? const Color(0xFF06B6D4).withValues(alpha: .15) : null,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(19),
          child: Column(
            children: [
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Container(
                      color: t.dark
                          ? const Color(0x1A38BDF8)
                          : const Color(0x99E0F2FE),
                      child: n.hasThumb
                          ? _thumb(n, double.infinity)
                          : Center(
                              child: NodeIcon(
                                folder: false,
                                category: n.category,
                                size: 54,
                              ),
                            ),
                    ),
                    Positioned(
                      left: 8,
                      bottom: 8,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: .9),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          ext.length > 5
                              ? ext.substring(0, 5).toUpperCase()
                              : ext.toUpperCase(),
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            letterSpacing: .6,
                            color: c.text,
                          ),
                        ),
                      ),
                    ),
                    Positioned(left: 8, top: 8, child: checkbox()),
                    Positioned(right: 8, top: 8, child: star()),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
                child: info,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _row(Tk t, FileNode n, bool last) {
    final sel = selected.contains(n.id);
    return InkWell(
      onTap: () => tap(n),
      onLongPress: () => toggle(n),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: sel ? const Color(0xFF06B6D4).withValues(alpha: .15) : null,
          border: last ? null : Border(bottom: BorderSide(color: t.tint(.06))),
        ),
        child: Row(
          children: [
            GestureDetector(
              onTap: () => toggle(n),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  n.hasThumb && !n.isFolder
                      ? _thumb(n, 42, w: 42, radius: 12)
                      : NodeIcon(
                          folder: n.isFolder,
                          category: n.category,
                          size: 42,
                        ),
                  if (sel)
                    Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        gradient: Tk.grad,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(
                        Icons.check_rounded,
                        color: Colors.white,
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          n.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      if (n.starred)
                        const Padding(
                          padding: EdgeInsets.only(left: 6),
                          child: Icon(
                            Icons.star_rounded,
                            size: 14,
                            color: Color(0xFFD97706),
                          ),
                        ),
                      if (n.shared)
                        const Padding(
                          padding: EdgeInsets.only(left: 6),
                          child: Pill('LINK', Color(0xFF0284C7)),
                        ),
                    ],
                  ),
                  Text(
                    '${n.isFolder ? '' : '${bytesLabel(n.size)} · '}${agoLabel(n.updatedAt)}',
                    style: TextStyle(fontSize: 12, color: t.tint(.45)),
                  ),
                ],
              ),
            ),
            IconButton(
              onPressed: () => menu(n),
              icon: Icon(Icons.more_horiz_rounded, color: t.tint(.6)),
            ),
          ],
        ),
      ),
    );
  }
}
