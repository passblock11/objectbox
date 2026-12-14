import 'package:flutter/material.dart';
import 'core/app_state.dart';
import 'ui/auth_screens.dart';
import 'ui/shell.dart';
import 'ui/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ObjectBoxApp());
}

class ObjectBoxApp extends StatefulWidget {
  const ObjectBoxApp({super.key});
  @override
  State<ObjectBoxApp> createState() => _ObjectBoxAppState();
}

class _ObjectBoxAppState extends State<ObjectBoxApp> {
  final state = AppState();
  @override
  void initState() {
    super.initState();
    state.init();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: state,
    builder: (_, _) => MaterialApp(
      title: 'ObjectBox',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(Brightness.light),
      darkTheme: buildTheme(Brightness.dark),
      themeMode: state.themeMode,
      home: !state.ready
          ? const Scaffold(body: Center(child: CircularProgressIndicator()))
          : state.serverUrl == null
          ? ConnectScreen(state: state)
          : state.user == null
          ? LoginScreen(state: state)
          : Shell(key: ValueKey(state.user!.id), state: state),
    ),
  );
}
