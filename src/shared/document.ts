export type Point = { x: number; y: number };
export type Vector = Point & { z: number };
export type Quad<T> = readonly [T, T, T, T];
export type Surface = {
  id: string;
  name: string;
  kind: 'stone' | 'glass' | 'column' | 'trim';
  corners: Quad<Vector>;
  receives: boolean;
  movableBlock?: boolean;
};
export type Rect = { u: number; v: number; width: number; height: number };
export type Region = Rect & { id: string; surfaceId: string; name: string; intensity: number };
export type Artwork = {
  id: string;
  name: string;
  ink: string;
  ground: string;
  mode: 'wave' | 'grid' | 'rings' | 'image';
  image?: HTMLImageElement;
};
export type Cue = { id: string; regionId: string; artworkId: string; start: number; end: number; fade: number };
export type LightCue = { second: number; level: number };
export type Venue = { angle: number; elevation: number; ambient: number; outlines: boolean; blocker: boolean };
export type Op = (message: string) => void;
export type RenderLayer = { region: Region; artwork: Artwork; gain: number; time: number };

export type ResponsePoint = { input: number; output: number };
export type Projector = {
  id: string;
  name: string;
  short: string;
  shade: string;
  position: Vector;
  rect: Rect;
  luminance: number;
  black: [number, number, number, number, number, number, number, number, number];
  response: ResponsePoint[];
  shutter: { close: number; open: number };
  feeds: string[];
};
export type RegionMark = 'free' | 'black' | 'lit';
export type BlackoutConfig = {
  start: number;
  end: number;
  nextCueId: string;
  shiftEarly: number;
  shiftLate: number;
  closeLead: number;
  openLead: number;
  /** 试排时黑场窗口是否跟随开场标识一起前后移动。 */
  followCue: boolean;
};
export const SHOW_LENGTH = 18;
