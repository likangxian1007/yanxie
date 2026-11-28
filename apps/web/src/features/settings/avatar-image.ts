import { tr } from '@/lib/i18n';

/** 上传前把图片居中裁成正方形、缩到 AVATAR_EDGE 像素，导出 WebP（不支持时退回 PNG） */
export const AVATAR_EDGE = 256;
/** 原图最大 20 MB：手机原图一般 3–10 MB，处理完只有几十 KB */
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

export class AvatarImageError extends Error {}

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // 落到 <img> 解码（个别浏览器不支持 imageOrientation 等选项）
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function prepareAvatarImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new AvatarImageError(tr('请选择一张图片'));
  if (file.size > MAX_SOURCE_BYTES)
    throw new AvatarImageError(tr('图片太大了，请换一张 20 MB 以内的'));
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await decode(file);
  } catch {
    throw new AvatarImageError(tr('这张图片无法读取，请换一张 PNG、JPG 或 WebP 图片'));
  }
  const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
  if (!w || !h) throw new AvatarImageError(tr('这张图片无法读取，请换一张 PNG、JPG 或 WebP 图片'));
  const side = Math.min(w, h);
  const edge = Math.min(AVATAR_EDGE, side);
  const canvas = document.createElement('canvas');
  canvas.width = edge;
  canvas.height = edge;
  const g = canvas.getContext('2d');
  if (!g) throw new AvatarImageError(tr('浏览器无法处理这张图片'));
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, edge, edge);
  if ('close' in source) source.close();
  const webp = await toBlob(canvas, 'image/webp', 0.9);
  if (webp && webp.type === 'image/webp') return webp;
  const png = await toBlob(canvas, 'image/png');
  if (!png) throw new AvatarImageError(tr('浏览器无法处理这张图片'));
  return png;
}
