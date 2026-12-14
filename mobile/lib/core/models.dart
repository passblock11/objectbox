class FileNode {
  FileNode({
    required this.id,
    required this.kind,
    required this.name,
    required this.size,
    this.mime,
    this.category,
    this.parentId,
    this.starred = false,
    this.hasThumb = false,
    this.updatedAt = 0,
    this.trashedAt,
    this.shared = false,
  });

  final String id;
  final String kind; // 'file' | 'folder'
  final String name;
  final int size;
  final String? mime;
  final String? category;
  final String? parentId;
  final bool starred;
  final bool hasThumb;
  final int updatedAt;
  final int? trashedAt;
  final bool shared;

  bool get isFolder => kind == 'folder';
  bool get isImage => category == 'images';
  bool get isVideo => category == 'videos';

  factory FileNode.fromJson(Map<String, dynamic> j) => FileNode(
    id: j['id'] as String,
    kind: j['kind'] as String,
    name: j['name'] as String,
    size: (j['size'] as num?)?.toInt() ?? 0,
    mime: j['mime'] as String?,
    category: j['category'] as String?,
    parentId: j['parentId'] as String?,
    starred: j['starred'] == true,
    hasThumb: j['hasThumb'] == true,
    updatedAt: (j['updatedAt'] as num?)?.toInt() ?? 0,
    trashedAt: (j['trashedAt'] as num?)?.toInt(),
    shared: j['shared'] == true,
  );
}

class Crumb {
  Crumb(this.id, this.name);
  final String id;
  final String name;
}

class ListResult {
  ListResult(this.items, this.path, this.total);
  final List<FileNode> items;
  final List<Crumb> path;
  final int total;
}

class AppUser {
  AppUser({
    required this.id,
    required this.username,
    required this.role,
    required this.totpEnabled,
    this.quotaBytes = 0,
  });
  final int quotaBytes;
  final String id;
  final String username;
  final String role;
  final bool totpEnabled;

  bool get isAdmin => role == 'admin';

  factory AppUser.fromJson(Map<String, dynamic> j) => AppUser(
    id: j['id'] as String,
    username: j['username'] as String,
    role: (j['role'] as String?) ?? 'user',
    totpEnabled: j['totpEnabled'] == true,
    quotaBytes: (j['quotaBytes'] as num?)?.toInt() ?? 0,
  );
}

class Usage {
  Usage(
    this.used,
    this.quota,
    this.byCategory,
    this.pendingCount,
    this.pendingBytes, [
    this.filesByCategory = const {},
  ]);
  final Map<String, int> filesByCategory;
  final int used;
  final int quota;
  final Map<String, int> byCategory;
  final int pendingCount;
  final int pendingBytes;
}
