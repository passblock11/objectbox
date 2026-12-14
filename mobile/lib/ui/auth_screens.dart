import 'dart:math';
import 'package:flutter/material.dart';
import '../core/api.dart';
import '../core/app_state.dart';
import 'kit.dart';
import 'theme.dart';

const _quips = [
  'Your files. Your server. Your rules.',
  'Self-hosted storage, encrypted at rest.',
  'Zero clouds were harmed in the making of this drive.',
];

class _AuthFrame extends StatelessWidget {
  const _AuthFrame({required this.state, required this.child});
  final AppState state;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Scaffold(
      body: SafeArea(
        child: Stack(
          children: [
            Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(20),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      ClipRRect(
                        borderRadius: BorderRadius.circular(18),
                        child: Image.asset(
                          'assets/logo.png',
                          width: 64,
                          height: 64,
                        ),
                      ),
                      const SizedBox(height: 18),
                      const GradText('ObjectBox', size: 38),
                      const SizedBox(height: 8),
                      Text(
                        _quips[Random().nextInt(_quips.length)],
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 14, color: t.tint(.5)),
                      ),
                      const SizedBox(height: 28),
                      Glass(
                        strong: true,
                        radius: 28,
                        padding: const EdgeInsets.all(24),
                        child: child,
                      ),
                      const SizedBox(height: 22),
                      Text(
                        'Self-hosted · encrypted at rest · open source',
                        style: TextStyle(fontSize: 12, color: t.tint(.3)),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            Positioned(right: 4, top: 4, child: ThemeButton(state: state)),
          ],
        ),
      ),
    );
  }
}

class ThemeButton extends StatelessWidget {
  const ThemeButton({super.key, required this.state});
  final AppState state;
  @override
  Widget build(BuildContext context) {
    final dark = Tk.of(context).dark;
    return Padding(
      padding: const EdgeInsets.all(8),
      child: Btn(
        icon: dark ? Icons.light_mode_rounded : Icons.dark_mode_rounded,
        onTap: () => state.setTheme(dark ? ThemeMode.light : ThemeMode.dark),
      ),
    );
  }
}

class ConnectScreen extends StatefulWidget {
  const ConnectScreen({super.key, required this.state});
  final AppState state;
  @override
  State<ConnectScreen> createState() => _ConnectScreenState();
}

class _ConnectScreenState extends State<ConnectScreen> {
  final ctrl = TextEditingController();
  bool busy = false;
  String? error;

  Future<void> go() async {
    if (ctrl.text.trim().isEmpty) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.state.setServer(ctrl.text);
    } on ApiException catch (e) {
      error = e.message;
    } catch (_) {
      error =
          'Could not reach that address. Check the IP/URL and that you are on the same network.';
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return _AuthFrame(
      state: widget.state,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Connect to your server',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 6),
          Text(
            'Enter the address you open ObjectBox at in a browser.',
            style: TextStyle(fontSize: 13, color: t.tint(.5)),
          ),
          const SizedBox(height: 16),
          Field(
            c: ctrl,
            label: 'Server address',
            hint: '192.168.1.10 or https://files.example.com',
            icon: Icons.dns_rounded,
            onSubmit: (_) => go(),
          ),
          if (error != null) _Err(error!),
          const SizedBox(height: 16),
          Btn(
            label: 'Connect',
            primary: true,
            expand: true,
            busy: busy,
            onTap: go,
          ),
        ],
      ),
    );
  }
}

class _Err extends StatelessWidget {
  const _Err(this.text);
  final String text;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Container(
      margin: const EdgeInsets.only(top: 14),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: const Color(0xFFF43F5E).withValues(alpha: .1),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: const Color(0xFFF43F5E).withValues(alpha: .3),
        ),
      ),
      child: Text(text, style: TextStyle(fontSize: 13, color: t.danger)),
    );
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, required this.state});
  final AppState state;
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final user = TextEditingController(),
      pass = TextEditingController(),
      code = TextEditingController(),
      token = TextEditingController();
  bool busy = false, needCode = false;
  bool? setupMode;
  String? error;

  @override
  void initState() {
    super.initState();
    widget.state.api
        .setupRequired()
        .then((v) {
          if (mounted) setState(() => setupMode = v);
        })
        .catchError((_) {
          if (mounted) setState(() => setupMode = false);
        });
  }

  Future<void> submit() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (setupMode == true) {
        await widget.state.setup(
          token.text.trim(),
          user.text.trim(),
          pass.text,
        );
      } else {
        final ok = await widget.state.login(
          user.text.trim(),
          pass.text,
          code: needCode ? code.text.trim() : null,
        );
        if (!ok && mounted) setState(() => needCode = true);
      }
    } on ApiException catch (e) {
      error = e.message;
    } catch (_) {
      error = 'Something broke';
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final setup = setupMode == true;
    return _AuthFrame(
      state: widget.state,
      child: setupMode == null
          ? const Padding(
              padding: EdgeInsets.symmetric(vertical: 30),
              child: Center(child: Spin(size: 26)),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  setup
                      ? 'Create the admin account'
                      : (needCode ? 'Two-factor check' : 'Welcome back'),
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                if (setup)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      'First run. Use the SETUP_TOKEN from your server .env.',
                      style: TextStyle(fontSize: 13, color: t.tint(.5)),
                    ),
                  ),
                const SizedBox(height: 16),
                if (!needCode) ...[
                  if (setup) ...[
                    Field(
                      c: token,
                      label: 'Setup token',
                      icon: Icons.vpn_key_rounded,
                      obscure: true,
                    ),
                    const SizedBox(height: 14),
                  ],
                  Field(c: user, label: 'Username', icon: Icons.person_rounded),
                  const SizedBox(height: 14),
                  Field(
                    c: pass,
                    label: setup ? 'Password (12+ characters)' : 'Password',
                    icon: Icons.lock_rounded,
                    obscure: true,
                    onSubmit: (_) => submit(),
                  ),
                ] else
                  Field(
                    c: code,
                    label: '6-digit code',
                    icon: Icons.verified_user_rounded,
                    number: true,
                    maxLen: 6,
                    autofocus: true,
                    onSubmit: (_) => submit(),
                  ),
                if (error != null) _Err(error!),
                const SizedBox(height: 18),
                Btn(
                  label: setup
                      ? 'Create admin & enter'
                      : (needCode ? 'Verify' : 'Unlock'),
                  primary: true,
                  expand: true,
                  busy: busy,
                  onTap: submit,
                ),
                const SizedBox(height: 10),
                Center(
                  child: TextButton(
                    onPressed: () => widget.state.changeServer(),
                    child: Text(
                      'Change server · ${widget.state.serverUrl}',
                      style: TextStyle(fontSize: 12, color: t.tint(.5)),
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
