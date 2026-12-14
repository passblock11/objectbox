import 'package:flutter/material.dart';
import '../core/api.dart';
import '../core/app_state.dart';
import '../core/format.dart';
import 'kit.dart';
import 'theme.dart';

class AdminPage extends StatefulWidget {
  const AdminPage({super.key, required this.state});
  final AppState state;
  @override
  State<AdminPage> createState() => _AdminPageState();
}

class _AdminPageState extends State<AdminPage> {
  ApiClient get api => widget.state.api;
  List<Map<String, dynamic>>? users;
  Map<String, dynamic>? sys;
  List<Map<String, dynamic>> log = [];

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final r = await Future.wait([
        api.get('/admin/users'),
        api.get('/admin/system'),
        api.get('/admin/audit', query: {'limit': 80}),
      ]);
      if (!mounted) return;
      setState(() {
        users = [
          for (final u in (r[0] as Map)['users'] as List)
            Map<String, dynamic>.from(u as Map),
        ];
        sys = Map<String, dynamic>.from(r[1] as Map);
        log = [
          for (final e in (r[2] as Map)['entries'] as List)
            Map<String, dynamic>.from(e as Map),
        ];
      });
    } on ApiException catch (e) {
      if (mounted) toast(context, e.message, err: true);
    }
  }

  Future<void> patch(String id, Map<String, dynamic> body, String ok) async {
    try {
      await api.patch('/admin/users/$id', body);
      if (mounted) toast(context, ok);
      load();
    } on ApiException catch (e) {
      if (mounted) toast(context, e.message, err: true);
    }
  }

  Future<void> addUser() async {
    final name = TextEditingController(),
        pw = TextEditingController(),
        quota = TextEditingController(text: '0');
    var role = 'user';
    await showSheet(
      context,
      title: 'Add user',
      body: (ctx) => StatefulBuilder(
        builder: (ctx, set) => Column(
          children: [
            Field(c: name, label: 'Username'),
            const SizedBox(height: 12),
            Field(c: pw, label: 'Password (12+)', obscure: true),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: SegmentedButton<String>(
                    showSelectedIcon: false,
                    segments: const [
                      ButtonSegment(value: 'user', label: Text('User')),
                      ButtonSegment(value: 'admin', label: Text('Admin')),
                    ],
                    selected: {role},
                    onSelectionChanged: (v) => set(() => role = v.first),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Field(c: quota, label: 'Quota (GB, 0 = unlimited)', number: true),
          ],
        ),
      ),
      footer: (ctx) => Row(
        children: [
          Btn(label: 'Cancel', onTap: () => Navigator.pop(ctx)),
          const SizedBox(width: 8),
          Btn(
            label: 'Create',
            primary: true,
            onTap: () async {
              try {
                await api.post(
                  '/admin/users',
                  body: {
                    'username': name.text.trim(),
                    'password': pw.text,
                    'role': role,
                    'quotaGb': num.tryParse(quota.text) ?? 0,
                  },
                );
                if (ctx.mounted) Navigator.pop(ctx);
                if (mounted) toast(context, 'User created');
                load();
              } on ApiException catch (e) {
                if (ctx.mounted) toast(ctx, e.message, err: true);
              }
            },
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final me = widget.state.user!;
    if (!me.isAdmin) return const SizedBox();
    Widget stat(IconData i, String label, String value, [String? sub]) => Glass(
      radius: 22,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(i, size: 20, color: t.cyan),
          const SizedBox(height: 10),
          Text(
            value,
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900),
          ),
          Text(
            '$label${sub != null ? ' · $sub' : ''}',
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 11.5, color: t.tint(.45)),
          ),
        ],
      ),
    );
    final sy = sys;
    return RefreshIndicator(
      onRefresh: load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 120),
        children: [
          const Padding(
            padding: EdgeInsets.only(bottom: 14),
            child: Align(
              alignment: Alignment.centerLeft,
              child: GradText('Admin'),
            ),
          ),
          if (sy != null) ...[
            GridView.count(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              crossAxisCount: 2,
              mainAxisSpacing: 12,
              crossAxisSpacing: 12,
              childAspectRatio: 1.45,
              children: [
                stat(
                  Icons.storage_rounded,
                  'Disk free',
                  bytesLabel(sy['diskFree'] as num),
                  'of ${bytesLabel(sy['diskTotal'] as num)}',
                ),
                stat(
                  Icons.show_chart_rounded,
                  'Stored (plaintext)',
                  bytesLabel(sy['bytes'] as num),
                  '${sy['files']} files',
                ),
                stat(Icons.people_rounded, 'Users', '${sy['users']}'),
                stat(
                  Icons.shield_rounded,
                  'Allowed networks',
                  '${(sy['allowedIps'] as List).length}',
                  (sy['allowedIps'] as List).take(2).join(', '),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Glass(
              radius: 22,
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Disk usage',
                        style: TextStyle(fontSize: 12, color: t.tint(.5)),
                      ),
                      Text(
                        '${((1 - (sy['diskFree'] as num) / (sy['diskTotal'] as num)) * 100).round()}%',
                        style: TextStyle(fontSize: 12, color: t.tint(.5)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Bar(1 - (sy['diskFree'] as num) / (sy['diskTotal'] as num)),
                ],
              ),
            ),
          ],
          const SizedBox(height: 16),
          Section(
            title: 'Users',
            icon: Icons.people_rounded,
            child: users == null
                ? const Spin()
                : Column(
                    children: [
                      Align(
                        alignment: Alignment.centerRight,
                        child: Btn(
                          label: 'Add user',
                          icon: Icons.person_add_rounded,
                          primary: true,
                          small: true,
                          onTap: addUser,
                        ),
                      ),
                      const SizedBox(height: 10),
                      for (final u in users!) _userCard(t, u, me.id),
                    ],
                  ),
          ),
          Section(
            title: 'Audit log',
            icon: Icons.history_rounded,
            child: Column(
              children: [
                for (final e in log)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SizedBox(
                          width: 62,
                          child: Text(
                            agoLabel((e['ts'] as num).toInt()),
                            style: TextStyle(fontSize: 11, color: t.tint(.4)),
                          ),
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text.rich(
                                TextSpan(
                                  children: [
                                    TextSpan(
                                      text: '${e['username'] ?? '—'}  ',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    TextSpan(
                                      text: '${e['action']}',
                                      style: TextStyle(
                                        fontFamily: 'monospace',
                                        color: '${e['action']}'.contains('fail')
                                            ? t.danger
                                            : t.text,
                                      ),
                                    ),
                                  ],
                                ),
                                style: const TextStyle(fontSize: 12),
                              ),
                              if ('${e['detail']}'.isNotEmpty)
                                Text(
                                  '${e['detail']}',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    color: t.tint(.55),
                                  ),
                                ),
                              Text(
                                '${e['ip']}',
                                style: TextStyle(
                                  fontFamily: 'monospace',
                                  fontSize: 10.5,
                                  color: t.tint(.3),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _userCard(Tk t, Map<String, dynamic> u, String myId) {
    final quota = (u['quotaBytes'] as num?)?.toInt() ?? 0;
    final used = (u['used'] as num?)?.toInt() ?? 0;
    final id = u['id'] as String;
    final disabled = u['disabled'] == true, locked = u['locked'] == true;
    return Opacity(
      opacity: disabled ? .55 : 1,
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: t.tint(.04),
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: t.line),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    '${u['username']}',
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                Text(
                  disabled ? 'Disabled' : (locked ? 'Locked' : 'Active'),
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: disabled ? t.tint(.5) : (locked ? t.warn : t.ok),
                  ),
                ),
              ],
            ),
            Text(
              '${u['role']}${u['totpEnabled'] == true ? ' · 2FA' : ''} · since ${DateTime.fromMillisecondsSinceEpoch((u['createdAt'] as num).toInt()).toLocal().toString().substring(0, 10)}',
              style: TextStyle(fontSize: 11.5, color: t.tint(.45)),
            ),
            const SizedBox(height: 8),
            Text(
              '${bytesLabel(used)}${quota > 0 ? ' / ${bytesLabel(quota)}' : ' used'}',
              style: const TextStyle(fontSize: 12.5),
            ),
            if (quota > 0)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Bar(used / quota),
              ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                if (locked)
                  Btn(
                    label: 'Unlock',
                    icon: Icons.lock_open_rounded,
                    small: true,
                    onTap: () => patch(id, {'unlock': true}, 'Unlocked'),
                  ),
                Btn(
                  label: 'Reset pw',
                  small: true,
                  onTap: () async {
                    final p = TextEditingController();
                    await showSheet(
                      context,
                      title: 'Reset password · ${u['username']}',
                      body: (ctx) => Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Field(
                            c: p,
                            label: 'New password (12+ chars)',
                            obscure: true,
                          ),
                          const SizedBox(height: 8),
                          Text(
                            'All of their sessions will be signed out.',
                            style: TextStyle(fontSize: 12, color: t.tint(.45)),
                          ),
                        ],
                      ),
                      footer: (ctx) => Row(
                        children: [
                          Btn(label: 'Cancel', onTap: () => Navigator.pop(ctx)),
                          const SizedBox(width: 8),
                          Btn(
                            label: 'Reset',
                            primary: true,
                            onTap: () {
                              if (p.text.length < 12) return;
                              Navigator.pop(ctx);
                              patch(id, {'password': p.text}, 'Password reset');
                            },
                          ),
                        ],
                      ),
                    );
                  },
                ),
                if (u['totpEnabled'] == true)
                  Btn(
                    label: 'Reset 2FA',
                    small: true,
                    onTap: () => patch(id, {'resetTotp': true}, '2FA reset'),
                  ),
                Btn(
                  label: 'Quota',
                  small: true,
                  onTap: () async {
                    final v = await promptSheet(
                      context,
                      title: 'Quota · ${u['username']}',
                      label: 'Quota in GB (0 = unlimited)',
                      initial: '${(quota / (1 << 30)).round()}',
                    );
                    final g = num.tryParse(v ?? '');
                    if (g != null) patch(id, {'quotaGb': g}, 'Quota updated');
                  },
                ),
                if (id != myId) ...[
                  Btn(
                    label: disabled ? 'Enable' : 'Disable',
                    icon: Icons.lock_rounded,
                    small: true,
                    onTap: () => patch(id, {
                      'disabled': !disabled,
                    }, disabled ? 'Enabled' : 'Disabled'),
                  ),
                  Btn(
                    label: 'Delete',
                    small: true,
                    danger: true,
                    onTap: () async {
                      if (await confirmSheet(
                        context,
                        title: 'Delete ${u['username']}?',
                        body:
                            'Their account and ALL their files are erased permanently.',
                        confirm: 'Delete user',
                        danger: true,
                      )) {
                        try {
                          await api.delete('/admin/users/$id');
                          if (mounted) toast(context, 'User deleted');
                          load();
                        } on ApiException catch (e) {
                          if (mounted) toast(context, e.message, err: true);
                        }
                      }
                    },
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }
}
