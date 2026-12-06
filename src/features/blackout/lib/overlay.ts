import type { Region, Surface, Vector } from '../../../shared/document';
import type { Point } from '../../../shared/document';
import { regionFootprint } from '../../mapping';
import type { Projector } from '../../../shared/document';

export type BlackoutOverlay = {
  active: boolean;
  machines: { projector: Projector; open: boolean; servesNext: boolean }[];
  regions: { region: Region; mark: 'free' | 'black' | 'lit'; leak: number; light: number }[];
};

type Camera = { project: (p: Vector) => Point };

/** 把机器的画面矩形、遮挡楔形和排练标记直接画在立面上。 */
export function paintBlackout(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  surfaces: Surface[],
  overlay: BlackoutOverlay,
) {
  for (const machine of overlay.machines) {
    const p = machine.projector;
    const corners = [
      { x: p.rect.u, y: p.rect.v },
      { x: p.rect.u + p.rect.width, y: p.rect.v },
      { x: p.rect.u + p.rect.width, y: p.rect.v + p.rect.height },
      { x: p.rect.u, y: p.rect.v + p.rect.height },
    ].map(corner => camera.project(wallToWorld(corner)));
    ctx.save();
    ctx.setLineDash(machine.open ? [6, 4] : [2, 5]);
    ctx.strokeStyle = machine.open ? p.shade : '#6d6467';
    ctx.lineWidth = machine.open ? 1.4 : 1;
    ctx.globalAlpha = machine.open ? .9 : .45;
    tracePolygon(ctx, corners);
    ctx.stroke();
    ctx.globalAlpha = .1;
    ctx.fillStyle = p.shade;
    ctx.fill();
    ctx.restore();
    label(ctx, camera.project(wallToWorld({ x: p.rect.u, y: p.rect.v })), p.short + ' ' + p.name, machine.open);
  }
  for (const item of overlay.regions) {
    const surface = surfaces.find(s => s.id === item.region.surfaceId);
    if (!surface) continue;
    const footprint = regionFootprint(surface, item.region).map(camera.project);
    tracePolygon(ctx, footprint);
    const color = item.mark === 'black' ? '#c0563f' : item.mark === 'lit' ? '#e0b04c' : '#8a7f83';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.globalAlpha = item.mark === 'free' ? .25 : .12;
    ctx.fill();
    ctx.globalAlpha = .95;
    ctx.lineWidth = item.mark === 'free' ? 1.4 : 2;
    ctx.setLineDash(item.mark === 'black' ? [7, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    const anchor = footprint[0];
    const tag = item.mark === 'black' ? '必黑' : item.mark === 'lit' ? '保留' : '自由';
    ctx.fillStyle = 'rgba(18,14,16,.78)';
    const text = tag + (item.mark === 'black' ? ' · 漏 ' + pct(item.leak) : item.mark === 'lit' ? ' · ' + Math.round(item.light * 100) + '%' : '');
    const width = ctx.measureText(text).width + 8;
    ctx.fillRect(anchor.x - 2, anchor.y - 13, width, 14);
    ctx.fillStyle = color;
    ctx.font = '10px "Space Mono", monospace';
    ctx.fillText(text, anchor.x + 2, anchor.y - 3);
  }
}

function wallToWorld(point: Point): Vector {
  return { x: -7 + point.x * 14, y: -4.4 + point.y * 8.5, z: 0.01 };
}

function tracePolygon(ctx: CanvasRenderingContext2D, polygon: readonly Point[]) {
  ctx.beginPath();
  polygon.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
  ctx.closePath();
}

function label(ctx: CanvasRenderingContext2D, at: Point, text: string, on: boolean) {
  ctx.font = '9px "Space Mono", monospace';
  ctx.fillStyle = on ? '#f3ddd0' : '#9a8f92';
  ctx.fillText(text, at.x + 4, at.y + 11);
}

function pct(value: number): string {
  return (value * 100).toFixed(1) + '%';
}
