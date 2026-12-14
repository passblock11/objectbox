import 'dart:convert';
import 'dart:typed_data';
import 'package:archive/archive.dart';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdfx/pdfx.dart';
import 'package:video_player/video_player.dart';
import 'package:xml/xml.dart';
import '../core/api.dart';
import '../core/format.dart';
import '../core/models.dart';
import 'kit.dart';
import 'theme.dart';

String _safe(String n) => n.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_');

Future<String> downloadToTemp(ApiClient api, FileNode n) async {
  final dir = await getTemporaryDirectory();
  final path = '${dir.path}/${_safe(n.name)}';
  await api.download(n.id, path);
  return path;
}

Future<String> downloadZipToTemp(
  ApiClient api,
  List<String> ids,
  String name,
) async {
  final dir = await getTemporaryDirectory();
  final path = '${dir.path}/${_safe(name)}.zip';
  await api.downloadZip(ids, path);
  return path;
}

enum Kind {
  image,
  video,
  audio,
  pdf,
  text,
  csv,
  json,
  markdown,
  zip,
  docx,
  xlsx,
  pptx,
  odf,
  other,
}

const _textExt = {
  'txt',
  'log',
  'md',
  'markdown',
  'json',
  'csv',
  'tsv',
  'xml',
  'html',
  'htm',
  'css',
  'js',
  'mjs',
  'ts',
  'tsx',
  'jsx',
  'py',
  'java',
  'kt',
  'kts',
  'dart',
  'c',
  'h',
  'cc',
  'cpp',
  'hpp',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'swift',
  'sh',
  'bash',
  'zsh',
  'bat',
  'ps1',
  'sql',
  'yml',
  'yaml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'env',
  'properties',
  'gradle',
  'lua',
  'r',
  'pl',
  'vue',
  'svelte',
  'scss',
  'less',
  'tex',
  'srt',
  'vtt',
  'gitignore',
  'dockerfile',
  'makefile',
  'lock',
  'rtf',
};
const _zipExt = {
  'zip',
  'apk',
  'aab',
  'xapk',
  'apks',
  'apkm',
  'jar',
  'war',
  'ipa',
  'epub',
  'appx',
  'msix',
  'nupkg',
  'whl',
  'vsix',
  'crx',
  'xpi',
};

Kind kindOf(FileNode n) {
  final e = n.name.contains('.')
      ? n.name.split('.').last.toLowerCase()
      : n.name.toLowerCase();
  final m = (n.mime ?? '').toLowerCase();
  if (n.category == 'images' || m.startsWith('image/')) return Kind.image;
  if (n.category == 'videos' || m.startsWith('video/')) return Kind.video;
  if (n.category == 'audio' || m.startsWith('audio/')) return Kind.audio;
  if (e == 'pdf' || m == 'application/pdf') return Kind.pdf;
  if (e == 'docx' || e == 'docm' || e == 'dotx') return Kind.docx;
  if (e == 'xlsx' || e == 'xlsm') return Kind.xlsx;
  if (e == 'pptx' || e == 'pptm') return Kind.pptx;
  if (e == 'odt' || e == 'ods' || e == 'odp') return Kind.odf;
  if (e == 'csv' || e == 'tsv') return Kind.csv;
  if (e == 'json' || e == 'geojson' || m == 'application/json')
    return Kind.json;
  if (e == 'md' || e == 'markdown') return Kind.markdown;
  if (_textExt.contains(e) ||
      m.startsWith('text/') ||
      m.contains('xml') ||
      m.contains('javascript'))
    return Kind.text;
  if (_zipExt.contains(e)) return Kind.zip;
  return Kind.other;
}

const _textCap = 5 * 1024 * 1024;
const _binCap = 200 * 1024 * 1024;

class PreviewScreen extends StatefulWidget {
  const PreviewScreen({
    super.key,
    required this.api,
    required this.files,
    required this.index,
    required this.onShare,
    required this.onDownload,
  });
  final ApiClient api;
  final List<FileNode> files;
  final int index;
  final void Function(FileNode) onShare, onDownload;
  @override
  State<PreviewScreen> createState() => _PreviewScreenState();
}

class _PreviewScreenState extends State<PreviewScreen> {
  late final PageController pages = PageController(initialPage: widget.index);
  late int index = widget.index;
  bool chrome = true;

  FileNode get cur => widget.files[index];

  @override
  void dispose() {
    pages.dispose();
    super.dispose();
  }

  Future<void> openExternal() async {
    toast(context, 'Opening…');
    try {
      final p = await downloadToTemp(widget.api, cur);
      final r = await OpenFilex.open(p);
      if (r.type != ResultType.done && mounted)
        toast(context, 'No app installed can open this type.', err: true);
    } catch (_) {
      if (mounted) toast(context, 'Could not open', err: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final dark = Theme(
      data: buildTheme(Brightness.dark),
      child: Builder(
        builder: (context) {
          final t = Tk(true);
          return Scaffold(
            backgroundColor: const Color(0xFF05080F),
            body: Stack(
              children: [
                PageView.builder(
                  controller: pages,
                  itemCount: widget.files.length,
                  onPageChanged: (i) => setState(() => index = i),
                  itemBuilder: (_, i) => GestureDetector(
                    onTap: () => setState(() => chrome = !chrome),
                    behavior: HitTestBehavior.translucent,
                    child: _Page(
                      key: ValueKey(widget.files[i].id),
                      api: widget.api,
                      node: widget.files[i],
                      onDownload: widget.onDownload,
                      onOpen: openExternal,
                    ),
                  ),
                ),
                if (chrome)
                  Positioned(
                    top: 0,
                    left: 0,
                    right: 0,
                    child: Container(
                      padding: EdgeInsets.fromLTRB(
                        8,
                        MediaQuery.of(context).padding.top + 6,
                        8,
                        12,
                      ),
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [
                            Colors.black.withValues(alpha: .75),
                            Colors.transparent,
                          ],
                        ),
                      ),
                      child: Row(
                        children: [
                          Btn(
                            icon: Icons.arrow_back_rounded,
                            onTap: () => Navigator.pop(context),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  cur.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w700,
                                    fontSize: 15,
                                  ),
                                ),
                                Text(
                                  '${index + 1} / ${widget.files.length} · ${bytesLabel(cur.size)}',
                                  style: TextStyle(
                                    color: t.tint(.6),
                                    fontSize: 11.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Btn(
                            icon: Icons.open_in_new_rounded,
                            onTap: openExternal,
                          ),
                          const SizedBox(width: 6),
                          Btn(
                            icon: Icons.share_rounded,
                            onTap: () => widget.onShare(cur),
                          ),
                          const SizedBox(width: 6),
                          Btn(
                            icon: Icons.download_rounded,
                            primary: true,
                            onTap: () => widget.onDownload(cur),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
    return dark;
  }
}

class _Page extends StatefulWidget {
  const _Page({
    super.key,
    required this.api,
    required this.node,
    required this.onDownload,
    required this.onOpen,
  });
  final ApiClient api;
  final FileNode node;
  final void Function(FileNode) onDownload;
  final VoidCallback onOpen;
  @override
  State<_Page> createState() => _PageState();
}

class _PageState extends State<_Page> {
  Kind get kind => kindOf(widget.node);
  FileNode get n => widget.node;
  ApiClient get api => widget.api;

  Uint8List? bytes;
  String? error, text;
  double progress = 0;
  VideoPlayerController? video;
  PdfControllerPinch? pdf;
  List<ArchiveFile>? entries;
  Object? doc; // parsed office content
  bool tooBig = false;

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void dispose() {
    video?.dispose();
    pdf?.dispose();
    super.dispose();
  }

  Future<Uint8List> _fetch() async {
    final b = await api.fetchBytes(
      n.id,
      onProgress: (r, t) {
        if (mounted && t > 0) setState(() => progress = r / t);
      },
    );
    return Uint8List.fromList(b);
  }

  Future<void> _start() async {
    try {
      switch (kind) {
        case Kind.image:
          return;
        case Kind.video:
        case Kind.audio:
          video = VideoPlayerController.networkUrl(
            Uri.parse(api.contentUrl(n.id)),
            httpHeaders: api.authHeaders,
          );
          await video!.initialize();
          if (mounted) setState(() {});
          await video!.play();
        case Kind.pdf:
          if (n.size > _binCap) return setState(() => tooBig = true);
          final b = await _fetch();
          pdf = PdfControllerPinch(document: PdfDocument.openData(b));
          if (mounted) setState(() {});
        case Kind.text || Kind.json || Kind.markdown || Kind.csv:
          if (n.size > _textCap) return setState(() => tooBig = true);
          final b = await _fetch();
          var s = utf8.decode(b, allowMalformed: true);
          if (kind == Kind.json) {
            try {
              s = const JsonEncoder.withIndent('  ').convert(jsonDecode(s));
            } catch (_) {}
          }
          if (mounted) setState(() => text = s);
        case Kind.zip:
          if (n.size > _binCap) return setState(() => tooBig = true);
          final a = ZipDecoder().decodeBytes(await _fetch());
          if (mounted) setState(() => entries = a.files.toList());
        case Kind.docx || Kind.xlsx || Kind.pptx || Kind.odf:
          if (n.size > _binCap) return setState(() => tooBig = true);
          final a = ZipDecoder().decodeBytes(await _fetch());
          final parsed = switch (kind) {
            Kind.docx => _docx(a),
            Kind.xlsx => _xlsx(a),
            Kind.pptx => _pptx(a),
            _ => _odf(a),
          };
          if (mounted) setState(() => doc = parsed);
        case Kind.other:
          return;
      }
    } catch (e) {
      if (mounted) setState(() => error = 'This file could not be previewed.');
    }
  }

  /* ---------- office parsers (text-level preview) ---------- */
  XmlDocument? _xml(Archive a, String name) {
    final f = a.findFile(name);
    if (f == null) return null;
    return XmlDocument.parse(utf8.decode(f.content, allowMalformed: true));
  }

  List<String> _docx(Archive a) {
    final d = _xml(a, 'word/document.xml');
    if (d == null) return [];
    return [
      for (final p in d.findAllElements('w:p'))
        p.descendants
            .whereType<XmlElement>()
            .map(
              (e) => e.name.local == 't'
                  ? e.innerText
                  : (e.name.local == 'tab'
                        ? '\t'
                        : (e.name.local == 'br' ? '\n' : '')),
            )
            .join(),
    ];
  }

  List<(String, List<List<String>>)> _xlsx(Archive a) {
    final shared = <String>[];
    final ss = _xml(a, 'xl/sharedStrings.xml');
    if (ss != null) {
      for (final si in ss.findAllElements('si')) {
        shared.add(si.findAllElements('t').map((e) => e.innerText).join());
      }
    }
    final names = <String>[];
    final wb = _xml(a, 'xl/workbook.xml');
    if (wb != null) {
      for (final s in wb.findAllElements('sheet')) {
        names.add(s.getAttribute('name') ?? 'Sheet');
      }
    }
    final sheets =
        a.files
            .where(
              (f) => RegExp(r'^xl/worksheets/sheet\d+\.xml$').hasMatch(f.name),
            )
            .toList()
          ..sort(
            (x, y) =>
                int.parse(
                  RegExp(r'\d+').firstMatch(x.name.split('/').last)!.group(0)!,
                ).compareTo(
                  int.parse(
                    RegExp(
                      r'\d+',
                    ).firstMatch(y.name.split('/').last)!.group(0)!,
                  ),
                ),
          );
    final out = <(String, List<List<String>>)>[];
    for (var i = 0; i < sheets.length && i < 8; i++) {
      final x = XmlDocument.parse(
        utf8.decode(sheets[i].content, allowMalformed: true),
      );
      final rows = <List<String>>[];
      for (final r in x.findAllElements('row').take(500)) {
        final cells = <int, String>{};
        var maxCol = 0;
        for (final c in r.findElements('c')) {
          final ref = c.getAttribute('r') ?? '';
          final letters = RegExp(r'[A-Z]+').firstMatch(ref)?.group(0) ?? 'A';
          var col = 0;
          for (final ch in letters.codeUnits) {
            col = col * 26 + (ch - 64);
          }
          col -= 1;
          if (col > 40) continue;
          final v =
              c.getElement('v')?.innerText ??
              c.findAllElements('t').map((e) => e.innerText).join();
          cells[col] = c.getAttribute('t') == 's'
              ? (shared.elementAtOrNull(int.tryParse(v) ?? -1) ?? '')
              : v;
          if (col > maxCol) maxCol = col;
        }
        rows.add([for (var k = 0; k <= maxCol; k++) cells[k] ?? '']);
      }
      out.add((i < names.length ? names[i] : 'Sheet ${i + 1}', rows));
    }
    return out;
  }

  List<String> _pptx(Archive a) {
    final slides =
        a.files
            .where(
              (f) => RegExp(r'^ppt/slides/slide\d+\.xml$').hasMatch(f.name),
            )
            .toList()
          ..sort(
            (x, y) =>
                int.parse(
                  RegExp(r'\d+').firstMatch(x.name.split('/').last)!.group(0)!,
                ).compareTo(
                  int.parse(
                    RegExp(
                      r'\d+',
                    ).firstMatch(y.name.split('/').last)!.group(0)!,
                  ),
                ),
          );
    return [
      for (final s in slides)
        XmlDocument.parse(utf8.decode(s.content, allowMalformed: true))
            .findAllElements('a:p')
            .map((p) => p.findAllElements('a:t').map((e) => e.innerText).join())
            .where((e) => e.isNotEmpty)
            .join('\n'),
    ];
  }

  List<String> _odf(Archive a) {
    final d = _xml(a, 'content.xml');
    if (d == null) return [];
    return [
      for (final p in d.descendants.whereType<XmlElement>().where(
        (e) => e.name.local == 'p' || e.name.local == 'h',
      ))
        p.innerText,
    ];
  }

  /* ---------- UI ---------- */
  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.of(context).padding.top + 70;
    if (error != null) return _info(context, error!);
    if (tooBig)
      return _info(
        context,
        'Too large to preview here (${bytesLabel(n.size)}).',
      );
    switch (kind) {
      case Kind.image:
        return InteractiveViewer(
          maxScale: 6,
          child: Center(
            child: CachedNetworkImage(
              imageUrl: api.contentUrl(n.id),
              httpHeaders: api.authHeaders,
              fit: BoxFit.contain,
              placeholder: (_, _) => n.hasThumb
                  ? CachedNetworkImage(
                      imageUrl: api.thumbUrl(n.id),
                      httpHeaders: api.authHeaders,
                      fit: BoxFit.contain,
                    )
                  : const Spin(size: 28),
              errorWidget: (_, _, _) => n.hasThumb
                  ? CachedNetworkImage(
                      imageUrl: api.thumbUrl(n.id),
                      httpHeaders: api.authHeaders,
                      fit: BoxFit.contain,
                      errorWidget: (_, _, _) =>
                          _info(context, 'Could not display this image.'),
                    )
                  : _info(context, 'Could not display this image.'),
            ),
          ),
        );
      case Kind.video:
      case Kind.audio:
        return _player(context);
      case Kind.pdf:
        return pdf == null
            ? _loading()
            : Padding(
                padding: EdgeInsets.only(top: top),
                child: PdfViewPinch(
                  controller: pdf!,
                  backgroundDecoration: const BoxDecoration(
                    color: Color(0xFF05080F),
                  ),
                ),
              );
      case Kind.text || Kind.json:
        return text == null ? _loading() : _TextView(text!, top: top);
      case Kind.markdown:
        return text == null ? _loading() : _MarkdownView(text!, top: top);
      case Kind.csv:
        return text == null
            ? _loading()
            : _CsvView(
                text!,
                tab: n.name.toLowerCase().endsWith('.tsv'),
                top: top,
              );
      case Kind.zip:
        return entries == null ? _loading() : _ZipView(entries!, top: top);
      case Kind.docx || Kind.odf:
        return doc == null
            ? _loading()
            : _ParasView(doc as List<String>, top: top);
      case Kind.pptx:
        return doc == null
            ? _loading()
            : _SlidesView(doc as List<String>, top: top);
      case Kind.xlsx:
        return doc == null
            ? _loading()
            : _SheetsView(doc as List<(String, List<List<String>>)>, top: top);
      case Kind.other:
        return _info(context, 'No in-app preview for this file type.');
    }
  }

  Widget _loading() => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Spin(size: 28),
        if (progress > 0)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: SizedBox(width: 160, child: Bar(progress)),
          ),
        if (progress > 0)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              '${(progress * 100).round()}%',
              style: const TextStyle(color: Colors.white54, fontSize: 12),
            ),
          ),
      ],
    ),
  );

  Widget _info(BuildContext context, String msg) => Center(
    child: Padding(
      padding: const EdgeInsets.all(28),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          NodeIcon(folder: false, category: n.category, size: 96),
          const SizedBox(height: 20),
          const Text(
            'No preview for this one',
            style: TextStyle(
              color: Colors.white,
              fontSize: 18,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            msg,
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.white60, fontSize: 13.5),
          ),
          const SizedBox(height: 6),
          Text(
            '${n.mime ?? 'unknown type'} · ${bytesLabel(n.size)}',
            style: const TextStyle(color: Colors.white38, fontSize: 12),
          ),
          const SizedBox(height: 22),
          Wrap(
            spacing: 10,
            runSpacing: 10,
            alignment: WrapAlignment.center,
            children: [
              Btn(
                label: 'Open with…',
                icon: Icons.open_in_new_rounded,
                onTap: widget.onOpen,
              ),
              Btn(
                label: 'Download',
                icon: Icons.download_rounded,
                primary: true,
                onTap: () => widget.onDownload(n),
              ),
            ],
          ),
        ],
      ),
    ),
  );

  Widget _player(BuildContext context) {
    final v = video;
    if (v == null || !v.value.isInitialized) return _loading();
    final audio = kind == Kind.audio;
    return StatefulBuilder(
      builder: (context, set) {
        v.addListener(() {});
        return ValueListenableBuilder<VideoPlayerValue>(
          valueListenable: v,
          builder: (_, val, _) {
            String fmt(Duration d) =>
                '${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';
            return Stack(
              alignment: Alignment.center,
              children: [
                if (audio)
                  Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      NodeIcon(folder: false, category: 'audio', size: 120),
                      const SizedBox(height: 24),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 30),
                        child: Text(
                          n.name,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  )
                else
                  AspectRatio(
                    aspectRatio: val.aspectRatio == 0
                        ? 16 / 9
                        : val.aspectRatio,
                    child: VideoPlayer(v),
                  ),
                Positioned(
                  left: 12,
                  right: 12,
                  bottom: 28,
                  child: Glass(
                    strong: true,
                    radius: 20,
                    padding: const EdgeInsets.fromLTRB(8, 4, 12, 4),
                    child: Row(
                      children: [
                        IconButton(
                          icon: Icon(
                            val.isPlaying
                                ? Icons.pause_rounded
                                : Icons.play_arrow_rounded,
                            color: Colors.white,
                          ),
                          onPressed: () => val.isPlaying ? v.pause() : v.play(),
                        ),
                        Text(
                          fmt(val.position),
                          style: const TextStyle(
                            color: Colors.white70,
                            fontSize: 12,
                          ),
                        ),
                        Expanded(
                          child: SliderTheme(
                            data: SliderTheme.of(context).copyWith(
                              trackHeight: 3,
                              thumbShape: const RoundSliderThumbShape(
                                enabledThumbRadius: 6,
                              ),
                            ),
                            child: Slider(
                              value: val.position.inMilliseconds
                                  .clamp(0, val.duration.inMilliseconds)
                                  .toDouble(),
                              max: val.duration.inMilliseconds.toDouble().clamp(
                                1,
                                double.infinity,
                              ),
                              onChanged: (x) =>
                                  v.seekTo(Duration(milliseconds: x.round())),
                            ),
                          ),
                        ),
                        Text(
                          fmt(val.duration),
                          style: const TextStyle(
                            color: Colors.white70,
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            );
          },
        );
      },
    );
  }
}

const _mono = TextStyle(
  fontFamily: 'monospace',
  fontSize: 12.5,
  height: 1.45,
  color: Color(0xFFE6EFFF),
);

class _TextView extends StatelessWidget {
  const _TextView(this.text, {required this.top});
  final String text;
  final double top;
  @override
  Widget build(BuildContext context) {
    final lines = text.split('\n');
    final shown = lines.length > 20000 ? lines.sublist(0, 20000) : lines;
    final w = '${shown.length}'.length;
    return Padding(
      padding: EdgeInsets.only(top: top),
      child: Stack(
        children: [
          Scrollbar(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: SizedBox(
                width: 4000,
                child: ListView.builder(
                  padding: const EdgeInsets.fromLTRB(8, 4, 12, 80),
                  itemCount: shown.length,
                  itemBuilder: (_, i) => Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 10.0 * w + 14,
                        child: Text(
                          '${i + 1}',
                          textAlign: TextAlign.right,
                          style: _mono.copyWith(color: Colors.white30),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          shown[i].isEmpty ? ' ' : shown[i],
                          style: _mono,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            right: 12,
            bottom: 24,
            child: Btn(
              icon: Icons.copy_rounded,
              small: true,
              onTap: () {
                Clipboard.setData(ClipboardData(text: text));
                toast(context, 'Copied');
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _MarkdownView extends StatelessWidget {
  const _MarkdownView(this.text, {required this.top});
  final String text;
  final double top;
  @override
  Widget build(BuildContext context) {
    final out = <Widget>[];
    var code = false;
    final buf = StringBuffer();
    for (final raw in text.split('\n')) {
      if (raw.trimLeft().startsWith('```')) {
        if (code) {
          out.add(
            Container(
              width: double.infinity,
              margin: const EdgeInsets.symmetric(vertical: 6),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.white10,
                borderRadius: BorderRadius.circular(12),
              ),
              child: SelectableText(buf.toString().trimRight(), style: _mono),
            ),
          );
          buf.clear();
        }
        code = !code;
        continue;
      }
      if (code) {
        buf.writeln(raw);
        continue;
      }
      final h = RegExp(r'^(#{1,6})\s+(.*)').firstMatch(raw);
      if (h != null) {
        final lvl = h.group(1)!.length;
        out.add(
          Padding(
            padding: EdgeInsets.only(top: lvl <= 2 ? 18 : 12, bottom: 6),
            child: SelectableText(
              h.group(2)!,
              style: TextStyle(
                color: Colors.white,
                fontWeight: FontWeight.w800,
                fontSize: [26.0, 22.0, 19.0, 17.0, 15.0, 14.0][lvl - 1],
              ),
            ),
          ),
        );
      } else if (RegExp(r'^\s*([-*+]|\d+\.)\s+').hasMatch(raw)) {
        out.add(
          Padding(
            padding: const EdgeInsets.only(left: 8, bottom: 3),
            child: SelectableText(
              '•  ${raw.replaceFirst(RegExp(r'^\s*([-*+]|\d+\.)\s+'), '')}',
              style: const TextStyle(
                color: Colors.white70,
                fontSize: 15,
                height: 1.5,
              ),
            ),
          ),
        );
      } else if (raw.startsWith('>')) {
        out.add(
          Container(
            margin: const EdgeInsets.symmetric(vertical: 4),
            padding: const EdgeInsets.only(left: 12),
            decoration: const BoxDecoration(
              border: Border(
                left: BorderSide(color: Color(0xFF38BDF8), width: 3),
              ),
            ),
            child: SelectableText(
              raw.replaceFirst(RegExp(r'^>\s?'), ''),
              style: const TextStyle(
                color: Colors.white60,
                fontSize: 15,
                height: 1.5,
              ),
            ),
          ),
        );
      } else if (raw.trim().isEmpty) {
        out.add(const SizedBox(height: 8));
      } else {
        out.add(
          SelectableText(
            raw.replaceAll(RegExp(r'[*_`]{1,3}'), ''),
            style: const TextStyle(
              color: Colors.white70,
              fontSize: 15,
              height: 1.55,
            ),
          ),
        );
      }
    }
    return ListView(
      padding: EdgeInsets.fromLTRB(20, top, 20, 80),
      children: out,
    );
  }
}

List<List<String>> parseCsv(String s, String sep) {
  final rows = <List<String>>[];
  var row = <String>[];
  final cell = StringBuffer();
  var q = false;
  for (var i = 0; i < s.length && rows.length < 1500; i++) {
    final c = s[i];
    if (q) {
      if (c == '"') {
        if (i + 1 < s.length && s[i + 1] == '"') {
          cell.write('"');
          i++;
        } else {
          q = false;
        }
      } else {
        cell.write(c);
      }
    } else if (c == '"') {
      q = true;
    } else if (c == sep) {
      row.add(cell.toString());
      cell.clear();
    } else if (c == '\n' || c == '\r') {
      if (c == '\r' && i + 1 < s.length && s[i + 1] == '\n') i++;
      row.add(cell.toString());
      cell.clear();
      rows.add(row);
      row = [];
    } else {
      cell.write(c);
    }
  }
  if (cell.isNotEmpty || row.isNotEmpty) {
    row.add(cell.toString());
    rows.add(row);
  }
  return rows;
}

class _Table extends StatelessWidget {
  const _Table(this.rows, {required this.top});
  final List<List<String>> rows;
  final double top;
  @override
  Widget build(BuildContext context) {
    final cols = rows.fold<int>(0, (m, r) => r.length > m ? r.length : m);
    return SingleChildScrollView(
      padding: EdgeInsets.only(top: top, bottom: 80),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Table(
          defaultColumnWidth: const IntrinsicColumnWidth(),
          border: TableBorder.all(color: Colors.white12, width: .6),
          children: [
            for (var i = 0; i < rows.length; i++)
              TableRow(
                decoration: BoxDecoration(
                  color: i == 0 ? Colors.white10 : null,
                ),
                children: [
                  for (var c = 0; c < cols; c++)
                    Container(
                      constraints: const BoxConstraints(
                        minWidth: 70,
                        maxWidth: 260,
                      ),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 7,
                      ),
                      child: Text(
                        c < rows[i].length ? rows[i][c] : '',
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: Colors.white.withValues(
                            alpha: i == 0 ? 1 : .8,
                          ),
                          fontWeight: i == 0
                              ? FontWeight.w800
                              : FontWeight.w400,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class _CsvView extends StatelessWidget {
  const _CsvView(this.text, {required this.tab, required this.top});
  final String text;
  final bool tab;
  final double top;
  @override
  Widget build(BuildContext context) =>
      _Table(parseCsv(text, tab ? '\t' : ','), top: top);
}

class _SheetsView extends StatefulWidget {
  const _SheetsView(this.sheets, {required this.top});
  final List<(String, List<List<String>>)> sheets;
  final double top;
  @override
  State<_SheetsView> createState() => _SheetsViewState();
}

class _SheetsViewState extends State<_SheetsView> {
  int i = 0;
  @override
  Widget build(BuildContext context) {
    if (widget.sheets.isEmpty)
      return const Center(
        child: Text('Empty workbook', style: TextStyle(color: Colors.white60)),
      );
    return Column(
      children: [
        SizedBox(height: widget.top),
        SizedBox(
          height: 44,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            children: [
              for (var k = 0; k < widget.sheets.length; k++)
                Padding(
                  padding: const EdgeInsets.only(right: 8, top: 6, bottom: 6),
                  child: ChoiceChip(
                    label: Text(widget.sheets[k].$1),
                    selected: i == k,
                    onSelected: (_) => setState(() => i = k),
                  ),
                ),
            ],
          ),
        ),
        Expanded(child: _Table(widget.sheets[i].$2, top: 0)),
      ],
    );
  }
}

class _ParasView extends StatelessWidget {
  const _ParasView(this.paras, {required this.top});
  final List<String> paras;
  final double top;
  @override
  Widget build(BuildContext context) => paras.isEmpty
      ? const Center(
          child: Text(
            'No readable text in this document',
            style: TextStyle(color: Colors.white60),
          ),
        )
      : ListView(
          padding: EdgeInsets.fromLTRB(20, top, 20, 80),
          children: [
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: .06),
                borderRadius: BorderRadius.circular(18),
              ),
              child: SelectableText(
                paras.join('\n'),
                style: const TextStyle(
                  color: Color(0xFFE6EFFF),
                  fontSize: 15,
                  height: 1.6,
                ),
              ),
            ),
            const SizedBox(height: 10),
            const Text(
              'Text-only preview. Use "Open with…" for the full layout.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.white38, fontSize: 12),
            ),
          ],
        );
}

class _SlidesView extends StatelessWidget {
  const _SlidesView(this.slides, {required this.top});
  final List<String> slides;
  final double top;
  @override
  Widget build(BuildContext context) => ListView.builder(
    padding: EdgeInsets.fromLTRB(20, top, 20, 80),
    itemCount: slides.length,
    itemBuilder: (_, i) => Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: .07),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: Colors.white12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'SLIDE ${i + 1}',
            style: const TextStyle(
              color: Color(0xFF38BDF8),
              fontSize: 11,
              fontWeight: FontWeight.w800,
              letterSpacing: 1,
            ),
          ),
          const SizedBox(height: 8),
          SelectableText(
            slides[i].isEmpty ? '(no text)' : slides[i],
            style: const TextStyle(
              color: Colors.white,
              fontSize: 15,
              height: 1.5,
            ),
          ),
        ],
      ),
    ),
  );
}

class _ZipView extends StatelessWidget {
  const _ZipView(this.files, {required this.top});
  final List<ArchiveFile> files;
  final double top;
  @override
  Widget build(BuildContext context) {
    final list = files.where((f) => f.isFile).toList();
    final total = list.fold<int>(0, (s, f) => s + f.size);
    return ListView.builder(
      padding: EdgeInsets.fromLTRB(16, top, 16, 80),
      itemCount: list.length + 1,
      itemBuilder: (_, i) {
        if (i == 0)
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Text(
              '${list.length} files · ${bytesLabel(total)} uncompressed',
              style: const TextStyle(color: Colors.white60, fontSize: 13),
            ),
          );
        final f = list[i - 1];
        final ext = f.name.contains('.')
            ? f.name.split('.').last.toLowerCase()
            : '';
        return Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: const BoxDecoration(
            border: Border(bottom: BorderSide(color: Colors.white10)),
          ),
          child: Row(
            children: [
              Icon(
                ['png', 'jpg', 'jpeg', 'webp', 'gif'].contains(ext)
                    ? Icons.image_rounded
                    : (ext == 'xml' || ext == 'json' || ext == 'dex'
                          ? Icons.code_rounded
                          : Icons.insert_drive_file_rounded),
                size: 18,
                color: Colors.white38,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  f.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: Colors.white, fontSize: 13),
                ),
              ),
              Text(
                bytesLabel(f.size),
                style: const TextStyle(color: Colors.white38, fontSize: 12),
              ),
            ],
          ),
        );
      },
    );
  }
}
