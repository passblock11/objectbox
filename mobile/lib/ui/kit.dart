import 'package:flutter/material.dart';
import 'theme.dart';

/// Sky backdrop (web `.aurora`).
class Aurora extends StatelessWidget {
  const Aurora({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    Widget blob(Color c, double o, Alignment a, double size) => Align(
      alignment: a,
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: RadialGradient(
            colors: [
              c.withValues(alpha: o),
              c.withValues(alpha: 0),
            ],
          ),
        ),
      ),
    );
    return Stack(
      children: [
        Positioned.fill(
          child: DecoratedBox(
            decoration: BoxDecoration(
              gradient: t.dark
                  ? null
                  : const LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Color(0xFFF4FAFF), Color(0xFFE6F1FF)],
                    ),
              color: t.dark ? const Color(0xFF060B18) : null,
            ),
          ),
        ),
        Positioned.fill(
          child: IgnorePointer(
            child: Stack(
              children: [
                blob(
                  t.dark ? const Color(0xFF0EA5E9) : const Color(0xFF7DD3FC),
                  t.dark ? .28 : .55,
                  const Alignment(-1.2, -1.0),
                  520,
                ),
                blob(
                  t.dark ? const Color(0xFF4F46E5) : const Color(0xFF93C5FD),
                  t.dark ? .26 : .5,
                  const Alignment(1.3, -.2),
                  460,
                ),
                blob(
                  t.dark ? const Color(0xFF06B6D4) : const Color(0xFFA5F3FC),
                  t.dark ? .22 : .5,
                  const Alignment(-.2, 1.3),
                  440,
                ),
              ],
            ),
          ),
        ),
        Positioned.fill(child: child),
      ],
    );
  }
}

class Glass extends StatelessWidget {
  const Glass({
    super.key,
    required this.child,
    this.radius = 24,
    this.strong = false,
    this.padding,
    this.onTap,
    this.color,
    this.border,
  });
  final Widget child;
  final double radius;
  final bool strong;
  final EdgeInsetsGeometry? padding;
  final VoidCallback? onTap;
  final Color? color;
  final Color? border;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final r = BorderRadius.circular(radius);
    final box = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: color ?? (strong ? t.glassStrong : t.glass),
        borderRadius: r,
        border: Border.all(color: border ?? (strong ? t.strongBorder : t.line)),
        boxShadow: t.dark
            ? null
            : [
                BoxShadow(
                  color: const Color(0xFF1E5096).withValues(alpha: .10),
                  blurRadius: 24,
                  offset: const Offset(0, 8),
                  spreadRadius: -14,
                ),
              ],
      ),
      child: child,
    );
    if (onTap == null) return box;
    return Material(
      color: Colors.transparent,
      borderRadius: r,
      child: InkWell(borderRadius: r, onTap: onTap, child: box),
    );
  }
}

class GradText extends StatelessWidget {
  const GradText(this.text, {super.key, this.size = 28});
  final String text;
  final double size;
  @override
  Widget build(BuildContext context) {
    final d = Tk.of(context).dark;
    return ShaderMask(
      shaderCallback: (r) => LinearGradient(
        colors: d
            ? const [Color(0xFF7DD3FC), Color(0xFFA5B4FC), Color(0xFF67E8F9)]
            : const [Color(0xFF0369A1), Color(0xFF2563EB), Color(0xFF0EA5E9)],
      ).createShader(r),
      child: Text(
        text,
        style: TextStyle(
          fontSize: size,
          fontWeight: FontWeight.w900,
          letterSpacing: -.5,
          color: Colors.white,
        ),
      ),
    );
  }
}

/// Web `.btn`.
class Btn extends StatelessWidget {
  const Btn({
    super.key,
    this.label,
    this.icon,
    this.onTap,
    this.primary = false,
    this.danger = false,
    this.small = false,
    this.busy = false,
    this.expand = false,
  });
  final String? label;
  final IconData? icon;
  final VoidCallback? onTap;
  final bool primary, danger, small, busy, expand;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final h = small ? 32.0 : 42.0;
    final fg = primary ? Colors.white : (danger ? t.danger : t.text);
    final r = BorderRadius.circular(small ? 11 : 14);
    final enabled = onTap != null && !busy;
    final child = Row(
      mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (busy)
          SizedBox(
            width: 16,
            height: 16,
            child: CircularProgressIndicator(strokeWidth: 2, color: fg),
          )
        else if (icon != null)
          Icon(icon, size: small ? 15 : 18, color: fg),
        if (label != null && (icon != null || busy)) const SizedBox(width: 8),
        if (label != null)
          Flexible(
            child: Text(
              label!,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: fg,
                fontWeight: FontWeight.w600,
                fontSize: small ? 12.5 : 14,
              ),
            ),
          ),
      ],
    );
    return Opacity(
      opacity: enabled || busy ? 1 : .45,
      child: Container(
        height: h,
        constraints: label == null ? BoxConstraints.tightFor(width: h) : null,
        decoration: BoxDecoration(
          gradient: primary ? Tk.grad : null,
          color: primary ? null : t.btn,
          borderRadius: r,
          border: primary ? null : Border.all(color: t.line),
          boxShadow: primary
              ? [
                  BoxShadow(
                    color: const Color(0xFF2563EB).withValues(alpha: .45),
                    blurRadius: 18,
                    offset: const Offset(0, 6),
                    spreadRadius: -6,
                  ),
                ]
              : null,
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: r,
            onTap: enabled ? onTap : null,
            child: Padding(
              padding: EdgeInsets.symmetric(
                horizontal: label == null ? 0 : (small ? 12 : 16),
              ),
              child: child,
            ),
          ),
        ),
      ),
    );
  }
}

class Field extends StatelessWidget {
  const Field({
    super.key,
    required this.c,
    this.label,
    this.hint,
    this.icon,
    this.obscure = false,
    this.number = false,
    this.maxLen,
    this.onSubmit,
    this.autofocus = false,
    this.onChanged,
    this.helper,
  });
  final TextEditingController c;
  final String? label, hint, helper;
  final IconData? icon;
  final bool obscure, number, autofocus;
  final int? maxLen;
  final ValueChanged<String>? onSubmit, onChanged;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: BorderSide(color: t.line),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (label != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Text(
              label!.toUpperCase(),
              style: TextStyle(
                fontSize: 11,
                letterSpacing: .9,
                color: t.label,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
        TextField(
          controller: c,
          obscureText: obscure,
          autofocus: autofocus,
          maxLength: maxLen,
          autocorrect: false,
          enableSuggestions: !obscure,
          keyboardType: number ? TextInputType.number : null,
          onSubmitted: onSubmit,
          onChanged: onChanged,
          style: TextStyle(fontSize: 15, color: t.text),
          decoration: InputDecoration(
            counterText: '',
            hintText: hint,
            helperText: helper,
            hintStyle: TextStyle(color: t.placeholder),
            prefixIcon: icon == null
                ? null
                : Icon(icon, size: 18, color: t.tint(.35)),
            filled: true,
            fillColor: t.input,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 14,
            ),
            enabledBorder: border,
            border: border,
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: const BorderSide(
                color: Color(0xFF0EA5E9),
                width: 1.6,
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class Bar extends StatelessWidget {
  const Bar(this.value, {super.key, this.height = 6});
  final double value;
  final double height;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(99),
      child: Container(
        height: height,
        color: t.tint(.1),
        alignment: Alignment.centerLeft,
        child: FractionallySizedBox(
          widthFactor: value.clamp(0, 1).toDouble(),
          child: Container(decoration: const BoxDecoration(gradient: Tk.grad)),
        ),
      ),
    );
  }
}

class Spin extends StatelessWidget {
  const Spin({super.key, this.size = 18});
  final double size;
  @override
  Widget build(BuildContext context) => SizedBox(
    width: size,
    height: size,
    child: const CircularProgressIndicator(
      strokeWidth: 2.2,
      color: Color(0xFF22D3EE),
    ),
  );
}

class Pill extends StatelessWidget {
  const Pill(this.text, this.color, {super.key});
  final String text;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
    decoration: BoxDecoration(
      color: color.withValues(alpha: .15),
      borderRadius: BorderRadius.circular(6),
    ),
    child: Text(
      text,
      style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: color),
    ),
  );
}

class Section extends StatelessWidget {
  const Section({
    super.key,
    required this.title,
    required this.icon,
    required this.child,
  });
  final String title;
  final IconData icon;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final t = Tk.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Glass(
        radius: 24,
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(icon, size: 20, color: t.cyan),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    title,
                    style: const TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -.2,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            child,
          ],
        ),
      ),
    );
  }
}

void toast(BuildContext c, String m, {bool err = false}) {
  final t = Tk.of(c);
  ScaffoldMessenger.maybeOf(c)
    ?..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(
          m,
          style: TextStyle(
            color: err ? t.danger : t.text,
            fontWeight: FontWeight.w600,
          ),
        ),
        backgroundColor: t.solid,
        behavior: SnackBarBehavior.floating,
        margin: const EdgeInsets.fromLTRB(16, 0, 16, 96),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: t.strongBorder),
        ),
      ),
    );
}

/// Bottom sheet in the web `Modal` style.
Future<T?> showSheet<T>(
  BuildContext context, {
  required String title,
  required Widget Function(BuildContext) body,
  Widget Function(BuildContext)? footer,
  bool tall = false,
}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    barrierColor: Colors.black.withValues(alpha: .3),
    builder: (ctx) {
      final t = Tk.of(ctx);
      return Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
        child: Container(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.of(ctx).size.height * (tall ? .92 : .88),
          ),
          decoration: BoxDecoration(
            color: t.solid,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(32)),
            border: Border.all(color: t.strongBorder),
          ),
          child: SafeArea(
            top: false,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  margin: const EdgeInsets.only(top: 10),
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: t.tint(.2),
                    borderRadius: BorderRadius.circular(9),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(24, 14, 14, 6),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          title,
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -.2,
                          ),
                        ),
                      ),
                      Btn(
                        icon: Icons.close_rounded,
                        small: true,
                        onTap: () => Navigator.pop(ctx),
                      ),
                    ],
                  ),
                ),
                Flexible(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
                    child: body(ctx),
                  ),
                ),
                if (footer != null)
                  Container(
                    padding: const EdgeInsets.fromLTRB(24, 12, 24, 14),
                    decoration: BoxDecoration(
                      border: Border(top: BorderSide(color: t.line)),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [footer(ctx)],
                    ),
                  ),
              ],
            ),
          ),
        ),
      );
    },
  );
}

Future<String?> promptSheet(
  BuildContext context, {
  required String title,
  required String label,
  String initial = '',
  String confirm = 'Save',
}) {
  final c = TextEditingController(text: initial);
  final dot = initial.lastIndexOf('.');
  c.selection = TextSelection(
    baseOffset: 0,
    extentOffset: dot > 0 ? dot : initial.length,
  );
  return showSheet<String>(
    context,
    title: title,
    body: (ctx) => Field(
      c: c,
      label: label,
      autofocus: true,
      onSubmit: (v) => v.trim().isEmpty ? null : Navigator.pop(ctx, v.trim()),
    ),
    footer: (ctx) => Row(
      children: [
        Btn(label: 'Cancel', onTap: () => Navigator.pop(ctx)),
        const SizedBox(width: 8),
        Btn(
          label: confirm,
          primary: true,
          onTap: () =>
              c.text.trim().isEmpty ? null : Navigator.pop(ctx, c.text.trim()),
        ),
      ],
    ),
  );
}

Future<bool> confirmSheet(
  BuildContext context, {
  required String title,
  required String body,
  required String confirm,
  bool danger = false,
}) async {
  final r = await showSheet<bool>(
    context,
    title: title,
    body: (ctx) => Text(
      body,
      style: TextStyle(fontSize: 14, height: 1.5, color: Tk.of(ctx).tint(.7)),
    ),
    footer: (ctx) => Row(
      children: [
        Btn(label: 'Cancel', onTap: () => Navigator.pop(ctx, false)),
        const SizedBox(width: 8),
        Btn(
          label: confirm,
          primary: !danger,
          danger: danger,
          onTap: () => Navigator.pop(ctx, true),
        ),
      ],
    ),
  );
  return r ?? false;
}
