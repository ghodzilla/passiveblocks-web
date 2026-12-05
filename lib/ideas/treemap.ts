export interface TreemapInput {
  id: string;
  value: number;
}

export interface TreemapRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  value: number;
}

interface AreaItem extends TreemapInput {
  area: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function split(items: AreaItem[], box: Box, out: TreemapRect[]): void {
  if (items.length === 0 || box.w <= 0 || box.h <= 0) return;
  if (items.length === 1) {
    const item = items[0];
    out.push({ id: item.id, x: box.x, y: box.y, w: box.w, h: box.h, value: item.value });
    return;
  }
  const total = items.reduce((sum, item) => sum + item.area, 0);
  if (!(total > 0)) return;
  let acc = 0;
  let cut = 0;
  while (cut < items.length - 1 && acc + items[cut].area <= total / 2) {
    acc += items[cut].area;
    cut += 1;
  }
  if (cut === 0) {
    acc = items[0].area;
    cut = 1;
  }
  const frac = acc / total;
  const head = items.slice(0, cut);
  const tail = items.slice(cut);
  if (box.w >= box.h) {
    const width = box.w * frac;
    split(head, { x: box.x, y: box.y, w: width, h: box.h }, out);
    split(tail, { x: box.x + width, y: box.y, w: box.w - width, h: box.h }, out);
  } else {
    const height = box.h * frac;
    split(head, { x: box.x, y: box.y, w: box.w, h: height }, out);
    split(tail, { x: box.x, y: box.y + height, w: box.w, h: box.h - height }, out);
  }
}

/** Binary treemap. Rectangles cover `width` × `height` and do not overlap. */
export function treemap(items: TreemapInput[], width: number, height: number): TreemapRect[] {
  const clean = items.filter((item) => Number.isFinite(item.value) && item.value > 0);
  const total = clean.reduce((sum, item) => sum + item.value, 0);
  if (!(total > 0) || !(width > 0) || !(height > 0)) return [];
  const seeded = clean
    .map((item) => ({ ...item, area: (item.value / total) * width * height }))
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  const out: TreemapRect[] = [];
  split(seeded, { x: 0, y: 0, w: width, h: height }, out);
  return out;
}
