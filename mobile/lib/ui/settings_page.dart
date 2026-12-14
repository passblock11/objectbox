import 'dart:math';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../core/api.dart';
import '../core/app_state.dart';
import '../core/format.dart';
import '../core/models.dart';
import 'kit.dart';
import 'theme.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key, required this.state, required this.onUsage});
  final AppState state;
  final VoidCallback onUsage;
  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  AppState get s => widget.state;
  ApiClient get api => s.api;
  Usage? usage;
  List<Map<String, dynamic>> sessions = [], shares = [];
  final cur = TextEditingController(),
      next = TextEditingController(),
      code = TextEditingController(),
      disPw = TextEditingController(),
      disCode = TextEditingController();
  Map<String, String>? totp;
  bool busyPw = false;
  // speed test
  bool testing = false;
  String? testErr;
  double? net, disk, netServer;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final r = await Future.wait([
        api.usage(),
        api.get('/account/sessions'),
        api.shares(),
      ]);
      if (!mounted) return;
      setState(() {
        usage = r[0] as Usage;
        sessions = [
          for (final x in (r[1] as Map)['sessions'] as List)
            Map<String, dynamic>.from(x as Map),
        ];
        shares = r[2] as List<Map<String, dynamic>>;
      });
    } on ApiException catch (e) {
      if (mounted) toast(context, e.message, err: true);
    }
  }

  void fail(Object e) =>
      toast(context, e is ApiException ? e.message : 'Failed', err: true);

  Future<void> refreshUser() => s.refreshUser();

  Future<double> _post(
    String path,
    Uint8List body,
    void Function(double)? server,
  ) async {
    final t0 = DateTime.now();
    final r = await api.dio.post(
      path,
      data: Stream.value(body),
      options: Options(
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': body.length,
        },
        sendTimeout: const Duration(minutes: 3),
      ),
    );
    if (r.statusCode == null || r.statusCode! >= 300)
      throw ApiException(r.statusCode ?? 0, 'Test failed (${r.statusCode})');
    if (server != null && r.data is Map && r.data['ms'] is num)
      server((r.data['ms'] as num).toDouble());
    return DateTime.now().difference(t0).inMilliseconds.toDouble();
  }

  Future<void> speedTest() async {
    setState(() {
      testing = true;
      testErr = null;
      net = disk = netServer = null;
    });
    try {
      final rnd = Random.secure();
      final block = Uint8List.fromList(
        List.generate(65536, (_) => rnd.nextInt(256)),
      );
      final body = Uint8List(512 * 65536);
      for (var i = 0; i < 512; i++) {
        body.setRange(i * 65536, (i + 1) * 65536, block);
      }
      const mb = 32.0;
      double? srv;
      final n = await _post('/speedtest/net', body, (v) => srv = v);
      setState(() => net = mb / (n / 1000));
      final d = await _post('/speedtest/disk', body, null);
      setState(() {
        disk = mb / (d / 1000);
        netServer = srv == null ? null : mb / (max(1, srv!) / 1000);
      });
    } on ApiException catch (e) {
      testErr = e.message;
    } catch (_) {
      testErr = 'Network error';
    }
    if (mounted) setState(() => testing = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final u = s.user!;
    String fmt(double? v) => v == null ? '…' : '${v.toStringAsFixed(1)} MB/s';
    return RefreshIndicator(
      onRefresh: load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 120),
        children: [
          const Padding(
            padding: EdgeInsets.only(bottom: 14),
            child: Align(
              alignment: Alignment.centerLeft,
              child: GradText('Settings'),
            ),
          ),

          Section(
            title: 'Storage breakdown',
            icon: Icons.storage_rounded,
            child: usage == null
                ? const Spin()
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text.rich(
                        TextSpan(
                          children: [
                            TextSpan(
                              text: bytesLabel(usage!.used),
                              style: const TextStyle(
                                fontSize: 26,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            TextSpan(
                              text: usage!.quota > 0
                                  ? '  of ${bytesLabel(usage!.quota)}'
                                  : '  used · no quota',
                              style: TextStyle(color: t.tint(.6)),
                            ),
                          ],
                        ),
                      ),
                      if (usage!.pendingCount > 0)
                        Container(
                          margin: const EdgeInsets.only(top: 12),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(
                              0xFFF59E0B,
                            ).withValues(alpha: .12),
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  '${usage!.pendingCount} unfinished upload${usage!.pendingCount > 1 ? 's' : ''} using ${bytesLabel(usage!.pendingBytes)} of the total',
                                  style: const TextStyle(fontSize: 13),
                                ),
                              ),
                              Btn(
                                label: 'Clear them',
                                small: true,
                                onTap: () async {
                                  try {
                                    await api.clearUnfinishedUploads();
                                    if (mounted)
                                      toast(
                                        context,
                                        'Unfinished uploads cleared',
                                      );
                                    load();
                                    widget.onUsage();
                                  } catch (e) {
                                    fail(e);
                                  }
                                },
                              ),
                            ],
                          ),
                        ),
                      const SizedBox(height: 14),
                      for (final c in cats)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 6),
                          child: Row(
                            children: [
                              NodeIcon(folder: false, category: c.id, size: 28),
                              const SizedBox(width: 10),
                              SizedBox(
                                width: 78,
                                child: Text(
                                  c.label,
                                  style: const TextStyle(fontSize: 13),
                                ),
                              ),
                              Expanded(
                                child: Bar(
                                  usage!.used > 0
                                      ? (usage!.byCategory[c.id] ?? 0) /
                                            usage!.used
                                      : 0,
                                ),
                              ),
                              const SizedBox(width: 10),
                              SizedBox(
                                width: 96,
                                child: Text(
                                  '${bytesLabel(usage!.byCategory[c.id] ?? 0)} · ${usage!.filesByCategory[c.id] ?? 0}',
                                  textAlign: TextAlign.right,
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    color: t.tint(.5),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
          ),

          Section(
            title: 'Connection speed test',
            icon: Icons.speed_rounded,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  "Sends 32 MB to the server twice to find what limits your upload speed: the network, or the server's encryption and disk.",
                  style: TextStyle(fontSize: 13, color: t.tint(.6)),
                ),
                const SizedBox(height: 12),
                Btn(
                  label: testing ? 'Testing…' : 'Run speed test',
                  primary: true,
                  busy: testing,
                  onTap: speedTest,
                ),
                if (testErr != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Text(
                      testErr!,
                      style: TextStyle(color: t.danger, fontSize: 13),
                    ),
                  ),
                if (net != null || disk != null) ...[
                  const SizedBox(height: 12),
                  Text.rich(
                    TextSpan(
                      children: [
                        const TextSpan(text: 'Network only: '),
                        TextSpan(
                          text: fmt(net),
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text.rich(
                    TextSpan(
                      children: [
                        const TextSpan(text: 'Network + encrypt + disk: '),
                        TextSpan(
                          text: fmt(disk),
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ],
                    ),
                  ),
                  if (net != null && disk != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(
                        net! < 9
                            ? 'The network between this phone and the server is the limit (Wi-Fi, weak signal, or a slow link). The app cannot go faster than that.'
                            : (disk! < net! * .6
                                  ? 'The network is fast but the server (CPU or disk) is slower. Check the server load.'
                                  : 'Both are fast. Uploads should run close to this speed.'),
                        style: TextStyle(fontSize: 12, color: t.tint(.55)),
                      ),
                    ),
                ],
              ],
            ),
          ),

          Section(
            title: 'Change password',
            icon: Icons.key_rounded,
            child: Column(
              children: [
                Field(c: cur, label: 'Current password', obscure: true),
                const SizedBox(height: 12),
                Field(
                  c: next,
                  label: 'New password (12+ chars)',
                  obscure: true,
                ),
                const SizedBox(height: 14),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Btn(
                    label: 'Update password',
                    primary: true,
                    busy: busyPw,
                    onTap: () async {
                      setState(() => busyPw = true);
                      try {
                        await api.post(
                          '/account/password',
                          body: {'current': cur.text, 'next': next.text},
                        );
                        cur.clear();
                        next.clear();
                        if (mounted)
                          toast(
                            context,
                            'Password changed — other sessions signed out',
                          );
                        load();
                      } catch (e) {
                        fail(e);
                      }
                      if (mounted) setState(() => busyPw = false);
                    },
                  ),
                ),
              ],
            ),
          ),

          Section(
            title: 'Two-factor authentication',
            icon: u.totpEnabled
                ? Icons.verified_user_rounded
                : Icons.shield_outlined,
            child: u.totpEnabled
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(
                            Icons.verified_user_rounded,
                            size: 16,
                            color: t.ok,
                          ),
                          const SizedBox(width: 8),
                          Text(
                            'Enabled. Nice.',
                            style: TextStyle(
                              color: t.ok,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Field(c: disPw, hint: 'Password', obscure: true),
                      const SizedBox(height: 10),
                      Field(
                        c: disCode,
                        hint: 'Current 6-digit code',
                        number: true,
                        maxLen: 6,
                      ),
                      const SizedBox(height: 12),
                      Btn(
                        label: 'Disable 2FA',
                        danger: true,
                        onTap: () async {
                          try {
                            await api.post(
                              '/account/totp/disable',
                              body: {
                                'password': disPw.text,
                                'code': disCode.text,
                              },
                            );
                            disPw.clear();
                            disCode.clear();
                            if (mounted) toast(context, '2FA disabled');
                            await refreshUser();
                          } catch (e) {
                            fail(e);
                          }
                        },
                      ),
                    ],
                  )
                : totp != null
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Scan with Google Authenticator, 1Password, Authy…',
                        style: TextStyle(fontSize: 13, color: t.tint(.6)),
                      ),
                      const SizedBox(height: 12),
                      Center(
                        child: Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(18),
                          ),
                          child: QrImageView(data: totp!['uri']!, size: 170),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Center(
                        child: InkWell(
                          onTap: () {
                            Clipboard.setData(
                              ClipboardData(text: totp!['secret']!),
                            );
                            toast(context, 'Secret copied');
                          },
                          child: Padding(
                            padding: const EdgeInsets.all(6),
                            child: Text(
                              '${totp!['secret']}  ⧉',
                              style: TextStyle(
                                fontFamily: 'monospace',
                                fontSize: 12,
                                color: t.tint(.6),
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: Field(
                              c: code,
                              hint: '6-digit code',
                              number: true,
                              maxLen: 6,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Btn(
                            label: 'Confirm',
                            primary: true,
                            onTap: () async {
                              try {
                                await api.post(
                                  '/account/totp/enable',
                                  body: {'code': code.text},
                                );
                                setState(() => totp = null);
                                code.clear();
                                if (mounted) toast(context, '2FA is on');
                                await refreshUser();
                              } catch (e) {
                                fail(e);
                              }
                            },
                          ),
                        ],
                      ),
                    ],
                  )
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        "Add a second lock. Even a stolen password won't get anyone in.",
                        style: TextStyle(fontSize: 13, color: t.tint(.6)),
                      ),
                      const SizedBox(height: 12),
                      Btn(
                        label: 'Set up 2FA',
                        primary: true,
                        onTap: () async {
                          try {
                            final r = await api.post(
                              '/account/totp/setup',
                              body: <String, dynamic>{},
                            );
                            setState(
                              () => totp = {
                                'secret': r['secret'] as String,
                                'uri': r['uri'] as String,
                              },
                            );
                          } catch (e) {
                            fail(e);
                          }
                        },
                      ),
                    ],
                  ),
          ),

          Section(
            title: 'Signed-in devices',
            icon: Icons.devices_rounded,
            child: Column(
              children: [
                for (final x in sessions)
                  Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
                    decoration: BoxDecoration(
                      color: t.tint(.04),
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: t.line),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Flexible(
                                    child: Text(
                                      '${x['ip']}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 14,
                                      ),
                                    ),
                                  ),
                                  if (x['current'] == true) ...[
                                    const SizedBox(width: 6),
                                    Pill('THIS DEVICE', t.ok),
                                  ],
                                ],
                              ),
                              Text(
                                '${(x['ua'] as String?)?.isNotEmpty == true ? x['ua'] : 'unknown'} · active ${agoLabel((x['lastSeen'] as num).toInt())}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 11,
                                  color: t.tint(.45),
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (x['current'] != true)
                          Btn(
                            icon: Icons.delete_outline_rounded,
                            small: true,
                            danger: true,
                            onTap: () async {
                              await api.delete('/account/sessions/${x['id']}');
                              load();
                            },
                          ),
                      ],
                    ),
                  ),
              ],
            ),
          ),

          Section(
            title: 'Share links',
            icon: Icons.link_rounded,
            child: shares.isEmpty
                ? Text(
                    'No active links.',
                    style: TextStyle(fontSize: 13, color: t.tint(.45)),
                  )
                : Column(
                    children: [
                      for (final x in shares)
                        Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
                          decoration: BoxDecoration(
                            color: t.tint(.04),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: t.line),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      '${x['name']}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 14,
                                      ),
                                    ),
                                    Text(
                                      '${x['downloads']}${x['maxDownloads'] != null ? '/${x['maxDownloads']}' : ''} downloads${(x['hasPassword'] == 1 || x['hasPassword'] == true) ? ' · locked' : ''}${x['expiresAt'] != null ? ' · expires ${DateTime.fromMillisecondsSinceEpoch((x['expiresAt'] as num).toInt()).toLocal().toString().substring(0, 10)}' : ''}',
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
                                onTap: () {
                                  Clipboard.setData(
                                    ClipboardData(
                                      text: api.shareUrl(x['token'] as String),
                                    ),
                                  );
                                  toast(context, 'Copied');
                                },
                              ),
                              const SizedBox(width: 6),
                              Btn(
                                icon: Icons.delete_outline_rounded,
                                small: true,
                                danger: true,
                                onTap: () async {
                                  await api.revokeShare(x['id'] as String);
                                  load();
                                },
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
          ),

          Section(
            title: 'This app',
            icon: Icons.phone_android_rounded,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'SERVER',
                  style: TextStyle(
                    fontSize: 11,
                    letterSpacing: .9,
                    color: t.label,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  s.serverUrl ?? '',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 14),
                Text(
                  'APPEARANCE',
                  style: TextStyle(
                    fontSize: 11,
                    letterSpacing: .9,
                    color: t.label,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 8),
                SegmentedButton<ThemeMode>(
                  showSelectedIcon: false,
                  segments: const [
                    ButtonSegment(
                      value: ThemeMode.system,
                      label: Text('System'),
                    ),
                    ButtonSegment(value: ThemeMode.light, label: Text('Light')),
                    ButtonSegment(value: ThemeMode.dark, label: Text('Dark')),
                  ],
                  selected: {s.themeMode},
                  onSelectionChanged: (v) => s.setTheme(v.first),
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: Btn(
                        label: 'Change server',
                        icon: Icons.swap_horiz_rounded,
                        onTap: () => s.changeServer(),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Btn(
                        label: 'Sign out',
                        icon: Icons.logout_rounded,
                        danger: true,
                        onTap: () => s.logout(),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
