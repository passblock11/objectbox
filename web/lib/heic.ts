'use client';
/** HEIC/HEIF (iPhone photos) can't be decoded by most browsers — convert in-browser (WASM, loaded on demand). */
export const isHeicName = (name: string, mime?: string | null) => /\.(heic|heif|hif)$/i.test(name) || /image\/hei[cf]/.test(mime ?? '');

let chain: Promise<unknown> = Promise.resolve(); // decode one at a time: WASM decoding is CPU/memory heavy
export function heicToJpeg(blob: Blob, quality = 0.85): Promise<Blob> {
  const run = async () => {
    const { heicTo } = await import('heic-to/csp');
    return heicTo({ blob, type: 'image/jpeg', quality });
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}
