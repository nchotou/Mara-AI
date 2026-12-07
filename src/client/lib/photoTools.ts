import type { AgentLook } from '../../shared/types.ts';

function toHex(value: number): string {
  return Math.min(255, Math.max(0, Math.round(value))).toString(16).padStart(2, '0');
}

function rgbHex(r: number, g: number, b: number): string {
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function sampleRegion(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): [number, number, number] {
  const data = ctx.getImageData(x, y, w, h).data;
  let r = 0;
  let g = 0;
  let b = 0;
  const count = Math.max(1, data.length / 4);
  for (let i = 0; i < data.length; i += 4) {
    r += data[i] ?? 180;
    g += data[i + 1] ?? 140;
    b += data[i + 2] ?? 120;
  }
  return [r / count, g / count, b / count];
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

/**
 * Center-crops and compresses an uploaded portrait to 320x320 JPEG (~25 KB)
 * and extracts a matching skin/hair/accent palette for stylized 3D avatars.
 */
export async function compressPortraitFile(file: File): Promise<{ dataUrl: string; palette: AgentLook }> {
  const img = await loadImageFromFile(file);
  const size = 320;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const srcSize = Math.min(img.naturalWidth || size, img.naturalHeight || size);
  const sx = Math.max(0, ((img.naturalWidth || size) - srcSize) / 2);
  const sy = Math.max(0, ((img.naturalHeight || size) - srcSize) / 2);
  ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, size, size);

  const [sr, sg, sb] = sampleRegion(ctx, 120, 120, 80, 80);
  const [hr, hg, hb] = sampleRegion(ctx, 110, 28, 100, 44);
  const [tr, tg, tb] = sampleRegion(ctx, 90, 250, 140, 50);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  const palette: AgentLook = {
    skin: rgbHex(sr, sg, sb),
    skinShade: rgbHex(sr * 0.84, sg * 0.82, sb * 0.8),
    hair: rgbHex(hr, hg, hb),
    hairStyle: hr + hg + hb < 240 ? 'crop' : 'bob',
    top: rgbHex(Math.max(36, tr), Math.max(36, tg), Math.max(36, tb)),
    accent: '#ff9b7a',
    backdrop: ['#2d2529', '#131012'],
  };
  return { dataUrl, palette };
}
