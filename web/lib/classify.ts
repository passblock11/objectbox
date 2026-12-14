const M: Record<string, string[]> = {
  images: 'jpg jpeg png gif webp avif bmp svg ico heic heif tiff'.split(' '),
  videos: 'mp4 m4v webm mov mkv avi wmv flv'.split(' '),
  audio: 'mp3 wav flac aac ogg m4a opus'.split(' '),
  documents: 'pdf doc docx xls xlsx ppt pptx txt md rtf csv odt epub pages numbers'.split(' '),
  archives: 'zip rar 7z tar gz tgz bz2 xz iso'.split(' '),
  apps: 'apk aab xapk apks apkm ipa exe msi msix appx dmg pkg deb rpm appimage snap flatpak jar'.split(' '),
  code: 'js ts tsx jsx json html css scss py go rs java c cpp h hpp sh bash zsh yml yaml toml sql php rb dart kt swift xml ini conf log env lua vue svelte'.split(' '),
};
export function classifyName(name: string): string {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  for (const [k, v] of Object.entries(M)) if (v.includes(ext)) return k;
  return 'other';
}
