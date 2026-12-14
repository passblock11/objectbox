import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// Design tokens, mirroring web/app/globals.css (light-blue theme + deep-navy dark theme).
class Tk {
  Tk(this.dark);
  final bool dark;
  static Tk of(BuildContext c) => Tk(Theme.of(c).brightness == Brightness.dark);

  Color get text => dark ? const Color(0xFFE6EFFF) : const Color(0xFF0C2A52);
  Color get ink => dark ? const Color(0xFF060B18) : const Color(0xFFEAF4FF);
  Color get label => text.withValues(alpha: dark ? .55 : .6);
  Color get placeholder => text.withValues(alpha: dark ? .35 : .38);
  Color get line => dark ? const Color(0x1FA0C8FF) : const Color(0x211E5096);
  Color get strongBorder =>
      dark ? const Color(0x29A0C8FF) : const Color(0x241E5096);
  Color get glass => dark ? const Color(0x0E96BEFF) : const Color(0x9EFFFFFF);
  Color get glassStrong =>
      dark ? const Color(0xDB0A142A) : const Color(0xE0FFFFFF);
  Color get solid => dark ? const Color(0xFF0A142A) : Colors.white;
  Color get btn => dark ? const Color(0x1796BEFF) : const Color(0xBFFFFFFF);
  Color get input => dark ? const Color(0x1296BEFF) : const Color(0xCCFFFFFF);
  Color get danger => dark ? const Color(0xFFFDA4AF) : const Color(0xFFBE123C);
  Color get cyan => dark ? const Color(0xFF67E8F9) : const Color(0xFF0891B2);
  Color tint(double a) => text.withValues(alpha: a);
  Color get ok => dark ? const Color(0xFF6EE7B7) : const Color(0xFF059669);
  Color get warn => dark ? const Color(0xFFFCD34D) : const Color(0xFFD97706);

  static const gradColors = [
    Color(0xFF0284C7),
    Color(0xFF2563EB),
    Color(0xFF0EA5E9),
  ];
  static const grad = LinearGradient(
    colors: gradColors,
    begin: Alignment.centerLeft,
    end: Alignment.centerRight,
  );
}

ThemeData buildTheme(Brightness b) {
  final t = Tk(b == Brightness.dark);
  final scheme = ColorScheme.fromSeed(
    seedColor: const Color(0xFF2563EB),
    brightness: b,
  ).copyWith(surface: t.solid, onSurface: t.text, error: t.danger);
  return ThemeData(
    useMaterial3: true,
    brightness: b,
    colorScheme: scheme,
    scaffoldBackgroundColor: Colors.transparent,
    canvasColor: t.solid,
    splashFactory: InkRipple.splashFactory,
    textTheme: Typography.material2021().black.apply(
      bodyColor: t.text,
      displayColor: t.text,
    ),
    dividerColor: t.line,
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
    textSelectionTheme: const TextSelectionThemeData(
      cursorColor: Color(0xFF0EA5E9),
    ),
  );
}

/* ---------- categories (same ids/colours as web/components/file-icon.tsx) ---------- */
class Cat {
  const Cat(
    this.id,
    this.label,
    this.icon,
    this.a,
    this.b,
    this.text,
    this.textDark,
  );
  final String id, label;
  final IconData icon;
  final Color a, b, text, textDark;
}

const cats = <Cat>[
  Cat(
    'images',
    'Images',
    Icons.image_rounded,
    Color(0xFFEC4899),
    Color(0xFFF43F5E),
    Color(0xFFDB2777),
    Color(0xFFF9A8D4),
  ),
  Cat(
    'videos',
    'Videos',
    Icons.videocam_rounded,
    Color(0xFF06B6D4),
    Color(0xFF6366F1),
    Color(0xFF4F46E5),
    Color(0xFFA5B4FC),
  ),
  Cat(
    'audio',
    'Audio',
    Icons.music_note_rounded,
    Color(0xFFFBBF24),
    Color(0xFFF97316),
    Color(0xFFD97706),
    Color(0xFFFCD34D),
  ),
  Cat(
    'documents',
    'Documents',
    Icons.description_rounded,
    Color(0xFF38BDF8),
    Color(0xFF3B82F6),
    Color(0xFF0284C7),
    Color(0xFF7DD3FC),
  ),
  Cat(
    'archives',
    'Archives',
    Icons.inventory_2_rounded,
    Color(0xFFFB923C),
    Color(0xFFEF4444),
    Color(0xFFEA580C),
    Color(0xFFFDBA74),
  ),
  Cat(
    'apps',
    'Apps',
    Icons.apps_rounded,
    Color(0xFF8B5CF6),
    Color(0xFFD946EF),
    Color(0xFF7C3AED),
    Color(0xFFC4B5FD),
  ),
  Cat(
    'code',
    'Code',
    Icons.code_rounded,
    Color(0xFF34D399),
    Color(0xFF14B8A6),
    Color(0xFF059669),
    Color(0xFF6EE7B7),
  ),
  Cat(
    'other',
    'Other',
    Icons.insert_drive_file_rounded,
    Color(0xFF94A3B8),
    Color(0xFF475569),
    Color(0xFF64748B),
    Color(0xFFCBD5E1),
  ),
];
Cat catOf(String? id) =>
    cats.firstWhere((c) => c.id == id, orElse: () => cats.last);

const _folderSvg =
    '''<svg viewBox="0 0 128 104" xmlns="http://www.w3.org/2000/svg">
<defs>
<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#59b8f8"/><stop offset="1" stop-color="#2d8ae0"/></linearGradient>
<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a6e0ff"/><stop offset="0.55" stop-color="#62c0fb"/><stop offset="1" stop-color="#3ba3f1"/></linearGradient>
</defs>
<path d="M8 14a8 8 0 0 1 8-8h26c3 0 5.6 1.2 7.5 3.4L56 17h56a8 8 0 0 1 8 8v65a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8z" fill="url(#b)"/>
<rect x="15" y="21" width="98" height="46" rx="5" fill="#fff" opacity="0.92"/>
<rect x="15" y="21" width="98" height="46" rx="5" fill="none" stroke="#bfe3ff" stroke-width="1"/>
<path d="M8 37a8 8 0 0 1 8-8h96a8 8 0 0 1 8 8v53a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8z" fill="url(#f)"/>
<path d="M16.5 29.6h95" stroke="#fff" stroke-opacity="0.7" stroke-width="1.2" stroke-linecap="round"/>
<path d="M8 90a8 8 0 0 0 8 8h96a8 8 0 0 0 8-8v-6c0 0-30 3-56 3S8 84 8 84z" fill="#2b86de" opacity="0.18"/>
</svg>''';

class FolderArt extends StatelessWidget {
  const FolderArt({super.key, this.size = 64});
  final double size;
  @override
  Widget build(BuildContext context) =>
      SvgPicture.string(_folderSvg, width: size * 1.2, height: size * .97);
}

class NodeIcon extends StatelessWidget {
  const NodeIcon({
    super.key,
    required this.folder,
    this.category,
    this.size = 40,
  });
  final bool folder;
  final String? category;
  final double size;
  @override
  Widget build(BuildContext context) {
    if (folder) return FolderArt(size: size);
    final c = catOf(category);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        gradient: LinearGradient(
          colors: [c.a, c.b],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(size * .28),
        boxShadow: [
          BoxShadow(
            color: c.b.withValues(alpha: .28),
            blurRadius: size * .3,
            offset: Offset(0, size * .1),
          ),
        ],
      ),
      child: Icon(c.icon, size: size * .5, color: Colors.white),
    );
  }
}
