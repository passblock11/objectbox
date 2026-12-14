import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ObjectBox', short_name: 'ObjectBox', description: 'Private, encrypted file storage.',
    start_url: '/drive', display: 'standalone', orientation: 'portrait',
    background_color: '#07070d', theme_color: '#07070d',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
