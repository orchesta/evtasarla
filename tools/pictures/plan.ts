// Drawn plans for the option cards: rooms as shapes, open rooms hatched, stairs stepped, the street below.
import { planLayout } from '../../app/core/layout.ts';
import { type House, isOpen, type Room, UNIT } from '../../app/core/model.ts';
import { resolveSpec } from '../../app/core/spec.ts';
import { canvas } from './studio.ts';

const LINE = '#eee7da',
  ROOM = '#4a4f55',
  HALL = '#7a6a56',
  OPEN = '#2a2d31',
  STAIR = '#e2b277',
  STREET = '#6d6a66';
const BG = '#191b1d';

function steps(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = BG;
  g.fillRect(x, y, w, h);
  g.strokeStyle = STAIR;
  g.lineWidth = 6;
  const along = w >= h,
    n = Math.max(3, Math.round((along ? w : h) / 17));
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (along) {
      g.moveTo(x + w * t, y);
      g.lineTo(x + w * t, y + h);
    } else {
      g.moveTo(x, y + h * t);
      g.lineTo(x + w, y + h * t);
    }
  }
  g.stroke();
}
function hatch(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = OPEN;
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(238,231,218,0.55)';
  g.lineWidth = 4;
  g.beginPath();
  for (let d = -h; d < w; d += 22) {
    g.moveTo(x + d, y + h);
    g.lineTo(x + d + h, y);
  }
  g.stroke();
  g.restore();
}

/** `scaleOf`: draw to the scale that fits this other house, so that sizes can be compared */
export function drawPlan(house: House, scaleOf?: House): HTMLCanvasElement {
  const { c, g } = canvas(576, 432, BG);
  const level = Math.min(1, house.floors.length - 1),
    rooms = house.floors[level].rooms;
  const L = planLayout(house, resolveSpec(house));
  const stairs = L.stairs.filter(s => s.storey === level).map(s => s.boxes),
    holes = L.inner.filter(s => s.storey === level - 1).map(s => s.hole);
  const all = [
    ...house.floors.flatMap(f => f.rooms.map(r => ({ x0: r.x, z0: r.z, x1: r.x + r.w, z1: r.z + r.d }))),
    ...stairs.map(b => ({ x0: b.x0 / UNIT, z0: b.z0 / UNIT, x1: b.x1 / UNIT, z1: b.z1 / UNIT })),
  ];
  const x0 = Math.min(...all.map(r => r.x0)),
    x1 = Math.max(...all.map(r => r.x1)),
    z0 = Math.min(...all.map(r => r.z0)),
    z1 = Math.max(...all.map(r => r.z1));
  const extent = (side: 'w' | 'd') => {
    const rooms = scaleOf!.floors.flatMap(f => f.rooms),
      from = side === 'w' ? 'x' : 'z';
    return Math.max(...rooms.map(r => r[from] + r[side])) - Math.min(...rooms.map(r => r[from]));
  };
  const k = scaleOf ? Math.min(520 / extent('w'), 340 / extent('d')) : Math.min(520 / (x1 - x0), 340 / (z1 - z0)),
    ox = 288 - ((x0 + x1) / 2) * k,
    oz = 190 - ((z0 + z1) / 2) * k;
  const rect = (r: Room) => [ox + r.x * k, oz + r.z * k, r.w * k, r.d * k] as const;
  for (const r of rooms) {
    const [x, y, w, h] = rect(r);
    if (isOpen(r)) hatch(g, x, y, w, h);
    else {
      g.fillStyle = r.k === 'sofa' || r.k === 'merdiven' ? HALL : ROOM;
      g.fillRect(x, y, w, h);
    }
  }
  // walls; an open side gets posts instead
  g.lineCap = 'square';
  for (const r of rooms) {
    const [x, y, w, h] = rect(r);
    const sides = [
      [x, y, x + w, y],
      [x + w, y, x + w, y + h],
      [x, y + h, x + w, y + h],
      [x, y, x, y + h],
    ];
    sides.forEach(([a, b, c2, d], side) => {
      const open = isOpen(r) && (r.open ? r.open.includes(side as 0) : true);
      g.strokeStyle = LINE;
      g.lineWidth = open ? 5 : 9;
      g.setLineDash(open ? [2, 22] : []);
      if (open) g.lineWidth = 12;
      g.beginPath();
      g.moveTo(a, b);
      g.lineTo(c2, d);
      g.stroke();
    });
  }
  g.setLineDash([]);
  const m = k / UNIT;
  for (const b of [...stairs, ...holes]) steps(g, ox + b.x0 * m, oz + b.z0 * m, (b.x1 - b.x0) * m, (b.z1 - b.z0) * m);
  street(g);
  return c;
}
export function street(g: CanvasRenderingContext2D) {
  g.fillStyle = STREET;
  g.fillRect(40, 392, 496, 24);
  g.strokeStyle = BG;
  g.lineWidth = 4;
  g.setLineDash([26, 22]);
  g.beginPath();
  g.moveTo(52, 404);
  g.lineTo(524, 404);
  g.stroke();
  g.setLineDash([]);
}
/** where the stair goes, the same little house three times: beside the gallery, out into the yard, inside */
export function drawStair(run: 'along' | 'out' | 'in'): HTMLCanvasElement {
  const { c, g } = canvas(576, 432, BG);
  g.fillStyle = ROOM;
  g.fillRect(70, 40, 436, 140);
  hatch(g, 70, 180, 436, 90);
  g.strokeStyle = LINE;
  g.lineWidth = 10;
  g.strokeRect(70, 40, 436, 140);
  g.beginPath();
  g.moveTo(288, 40);
  g.lineTo(288, 180);
  g.stroke();
  g.lineWidth = 12;
  g.setLineDash([2, 34]);
  g.lineCap = 'square';
  g.beginPath();
  g.moveTo(70, 270);
  g.lineTo(506, 270);
  g.stroke();
  g.setLineDash([]);
  if (run === 'along') steps(g, 150, 278, 250, 74);
  else if (run === 'out') steps(g, 330, 270, 84, 116);
  else {
    steps(g, 232, 62, 112, 112);
    g.strokeStyle = LINE;
    g.lineWidth = 8;
    g.strokeRect(232, 62, 112, 112);
  }
  if (run !== 'out') street(g);
  return c;
}
