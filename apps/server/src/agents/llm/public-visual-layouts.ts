import { createCanvas } from '@napi-rs/canvas';
import { z } from 'zod';

export const publicVisualLayouts = ['table', 'grouped_table', 'process_diagram'] as const;
export type PublicVisualLayout = (typeof publicVisualLayouts)[number];

const layoutResponse = z.strictObject({
  layout: z.enum([...publicVisualLayouts, 'unsupported']),
});

export function readVisualLayout(value: unknown): PublicVisualLayout | undefined {
  const result = layoutResponse.safeParse(value);
  if (result.success && result.data.layout !== 'unsupported') return result.data.layout;
}

function renderLayout(layout: PublicVisualLayout) {
  const canvas = createCanvas(384, 224);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#242424';
  ctx.lineWidth = 3;

  const line = (x: number, y: number, toX: number, toY: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(toX, toY);
    ctx.stroke();
  };

  if (layout === 'process_diagram') {
    for (const left of [24, 152, 280]) ctx.strokeRect(left, 82, 80, 60);
    for (const left of [104, 232]) {
      const tip = left + 48;
      line(left, 112, tip, 112);
      line(tip - 12, 104, tip, 112);
      line(tip - 12, 120, tip, 112);
    }
  } else {
    ctx.strokeRect(32, 32, 320, 160);
    for (const y of [72, 112, 152]) line(32, y, 352, y);
    for (const x of [112, 192, 272]) {
      const top = layout === 'grouped_table' && x !== 192 ? 72 : 32;
      line(x, top, x, 192);
    }
  }
  return 'data:image/png;base64,' + canvas.toBuffer('image/png').toString('base64');
}

/** Only canonical templates are rendered. Neither this function nor the cache takes project input. */
let gallery: ReadonlyArray<{ layout: PublicVisualLayout; url: string }> | undefined;
export function publicVisualGallery() {
  return (gallery ??= publicVisualLayouts.map((layout) => ({ layout, url: renderLayout(layout) })));
}
