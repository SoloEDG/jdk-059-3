import type { Point, Rect, Surface, Vector } from '../../../shared/document';
import { surfacePoint } from '../../../shared/numeric';

/** 立面在墙面上的归一化范围，所有投影机画面矩形都以它为准。 */
export const WALL = { x: -7, y: -4.4, width: 14, height: 8.5 };
export const LEAK_LIMIT = 0.045;
export const LIT_TARGET = 0.46;
export const IMAGE_LUMINANCE = 0.92;
export const SHOW_END = 18;

export function wallUV(point: Vector): Point {
  return { x: (point.x - WALL.x) / WALL.width, y: (point.y - WALL.y) / WALL.height };
}

export function wallPoint(u: number, v: number, z = 0): Vector {
  return { x: WALL.x + u * WALL.width, y: WALL.y + v * WALL.height, z };
}

type Block = { x0: number; x1: number; y0: number; y1: number; zf: number };

const columnBlocks: Block[] = [-3.92, 3.38].map(x => ({
  x0: x, x1: x + .64, y0: -3.11, y1: 3.73, zf: .95,
}));

const annexBlock: Block = { x0: 4.35, x1: 5.55, y0: 1.04, y1: 3.9, zf: 1.4 };

function blockers(withAnnex: boolean): Block[] {
  return withAnnex ? [...columnBlocks, annexBlock] : columnBlocks;
}

/** 从机器镜头到立面点之间，是否被立柱或临时挡板截断。 */
export function isOccluded(origin: Vector, target: Vector, withAnnex: boolean): boolean {
  for (const block of blockers(withAnnex)) {
    if (block.zf <= target.z || block.zf >= origin.z) continue;
    const t = (block.zf - origin.z) / (target.z - origin.z);
    if (t <= 0 || t >= 1) continue;
    const x = origin.x + (target.x - origin.x) * t;
    const y = origin.y + (target.y - origin.y) * t;
    if (x >= block.x0 && x <= block.x1 && y >= block.y0 && y <= block.y1) return true;
  }
  return false;
}

/** 门洞是全开口，玻璃窗只透一小部分光，其余是实墙。 */
export function apertureTransmission(surfaceId: string): number {
  if (surfaceId === 'door') return 1;
  if (surfaceId.startsWith('window')) return .22;
  return 1;
}

export function isAperture(surface: Surface): boolean {
  return surface.id === 'door' || surface.id.startsWith('window');
}

export type SamplePoint = { point: Vector; wall: Point };

/** 九点采样，避开区域边缘，便于稳定估算覆盖与亮度。 */
export function sampleRegion(surface: Surface, region: Rect): SamplePoint[] {
  const out: SamplePoint[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const u = region.u + (col + .5) / 3 * region.width;
      const v = region.v + (row + .5) / 3 * region.height;
      const point = surfacePoint(surface.corners, u, v);
      out.push({ point, wall: wallUV(point) });
    }
  }
  return out;
}

export function regionWallBounds(surface: Surface, region: Rect): { u0:number; u1:number; v0:number; v1:number } {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const u of [region.u, region.u + region.width]) {
    for (const v of [region.v, region.v + region.height]) {
      const wall = wallUV(surfacePoint(surface.corners, u, v));
      u0 = Math.min(u0, wall.x); u1 = Math.max(u1, wall.x);
      v0 = Math.min(v0, wall.y); v1 = Math.max(v1, wall.y);
    }
  }
  return { u0, u1, v0, v1 };
}

/** 画面矩形是否覆盖了该区域的墙面范围。 */
export function rectCovers(rect: Rect, bounds: { u0:number; u1:number; v0:number; v1:number }): boolean {
  return rect.u <= bounds.u1 && rect.u + rect.width >= bounds.u0
    && rect.v <= bounds.v1 && rect.v + rect.height >= bounds.v0;
}
