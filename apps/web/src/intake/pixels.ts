// Moving pictures between the browser (files, bitmaps, canvases, blobs) and the
// plain pixel buffers the intake engine works on.

import type { Raster } from '@ludidux/intake';

export async function rasterFromBlob(blob: Blob, maxSide = 3200): Promise<Raster> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const img = ctx.getImageData(0, 0, c.width, c.height);
  return { width: c.width, height: c.height, data: img.data };
}

export function canvasFromRaster(r: Raster): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = r.width;
  c.height = r.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0);
  return c;
}

/** JPEG for solid faces, PNG where the outline left transparent corners (hexes, odd shapes). */
export function blobFromRaster(r: Raster, transparent = false): Promise<Blob> {
  const c = canvasFromRaster(r);
  return new Promise((res) => c.toBlob((b) => res(b!), transparent ? 'image/png' : 'image/jpeg', 0.9));
}
