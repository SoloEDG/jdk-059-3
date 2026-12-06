import type { Projector } from '../../../shared/document';
import { IMAGE_LUMINANCE, isOccluded, rectCovers, regionWallBounds } from '../lib/geometry';
import type { SamplePoint } from '../lib/geometry';
import type { Region, Surface } from '../../../shared/document';
export type { SamplePoint } from '../lib/geometry';

/**
 * 八台机器的实配：位置在南广场，rect 是画面在主立面归一化坐标上的落点。
 * black 为 3×3 九宫格黑电平（0~1，0.1 表示 10% 灰度仍漏出），response 为不同亮度档实测响应。
 */
export const projectors: Projector[] = [
  { id:'p-west', name:'西侧机 A', short:'A', shade:'#e9a24f', position:{x:-10.6,y:1.7,z:3.1},
    rect:{u:.01,v:.03,width:.35,height:.93}, luminance:.86,
    black:[.055,.061,.067,.058,.064,.07,.062,.069,.075],
    response:[{input:0,output:0},{input:.1,output:.09},{input:.3,output:.27},{input:.6,output:.54},{input:.9,output:.8},{input:1,output:.86}],
    shutter:{close:.34,open:.42}, feeds:['wall-pattern','pillar-1','frieze-pattern'] },
  { id:'p-west-hi', name:'西侧机 B', short:'B', shade:'#f0c15c', position:{x:-8.9,y:2.2,z:4.4},
    rect:{u:.02,v:.18,width:.31,height:.5}, luminance:.9,
    black:[.038,.042,.046,.04,.044,.048,.045,.049,.052],
    response:[{input:0,output:0},{input:.1,output:.092},{input:.3,output:.28},{input:.6,output:.56},{input:.9,output:.83},{input:1,output:.9}],
    shutter:{close:.28,open:.36}, feeds:['light-1','light-2','wall-pattern'] },
  { id:'p-mid', name:'中置机 C', short:'C', shade:'#9fc3ea', position:{x:-2.1,y:2.6,z:6.2},
    rect:{u:.3,v:.04,width:.4,height:.92}, luminance:.82,
    black:[.09,.082,.076,.085,.079,.073,.088,.083,.078],
    response:[{input:0,output:0},{input:.1,output:.075},{input:.3,output:.24},{input:.6,output:.49},{input:.9,output:.74},{input:1,output:.82}],
    shutter:{close:.46,open:.55}, feeds:['wall-pattern','door-pattern','frieze-pattern','light-3','pillar-1','pillar-2'] },
  { id:'p-east', name:'东侧机 D', short:'D', shade:'#7fb7d8', position:{x:6.4,y:2.4,z:5.1},
    rect:{u:.64,v:.05,width:.35,height:.9}, luminance:.84,
    black:[.06,.056,.052,.064,.058,.054,.068,.062,.057],
    response:[{input:0,output:0},{input:.1,output:.086},{input:.3,output:.255},{input:.6,output:.51},{input:.9,output:.78},{input:1,output:.84}],
    shutter:{close:.31,open:.4}, feeds:['wall-pattern','light-4','light-5','pillar-2'] },
  { id:'p-door', name:'门洞机 E', short:'E', shade:'#e58f8f', position:{x:-.3,y:-.6,z:2.2},
    rect:{u:.4,v:.42,width:.2,height:.45}, luminance:.94,
    black:[.11,.105,.099,.115,.108,.102,.112,.107,.101],
    response:[{input:0,output:0},{input:.1,output:.081},{input:.3,output:.265},{input:.6,output:.57},{input:.9,output:.86},{input:1,output:.94}],
    shutter:{close:.39,open:.5}, feeds:['door-pattern','frieze-pattern'] },
  { id:'p-high', name:'高窗机 F', short:'F', shade:'#b8d17a', position:{x:1.2,y:4.9,z:7.4},
    rect:{u:.22,v:.6,width:.56,height:.36}, luminance:.88,
    black:[.048,.052,.055,.051,.054,.058,.053,.056,.06],
    response:[{input:0,output:0},{input:.1,output:.088},{input:.3,output:.27},{input:.6,output:.54},{input:.9,output:.81},{input:1,output:.88}],
    shutter:{close:.27,open:.35}, feeds:['light-3','light-4','frieze-pattern'] },
  { id:'p-annex', name:'挡板机 G', short:'G', shade:'#c9a2d8', position:{x:8.7,y:1.4,z:4.8},
    rect:{u:.78,v:.28,width:.21,height:.66}, luminance:.78,
    black:[.07,.075,.081,.073,.079,.085,.076,.082,.088],
    response:[{input:0,output:0},{input:.1,output:.078},{input:.3,output:.235},{input:.6,output:.48},{input:.9,output:.71},{input:1,output:.78}],
    shutter:{close:.35,open:.44}, feeds:['wall-pattern','pillar-2'] },
  { id:'p-aux', name:'备用机 H', short:'H', shade:'#d5b18c', position:{x:-5.8,y:3.1,z:7.9},
    rect:{u:.06,v:.55,width:.42,height:.4}, luminance:.8,
    black:[.08,.084,.088,.086,.089,.092,.088,.091,.095],
    response:[{input:0,output:0},{input:.1,output:.072},{input:.3,output:.23},{input:.6,output:.47},{input:.9,output:.71},{input:1,output:.8}],
    shutter:{close:.42,open:.52}, feeds:['frieze-pattern','light-1','light-2'] },
];

/** 哪些机器的画面矩形实际落在这块区域上。 */
export function feedersFor(surface: Surface, region: Region): Projector[] {
  const bounds = regionWallBounds(surface, region);
  return projectors.filter(projector => rectCovers(projector.rect, bounds));
}

/** 实测响应折线，黑场时按输入 0 的黑电平直接换算。 */
export function responseAt(projector: Projector, input: number): number {
  const curve = projector.response;
  if (input <= curve[0].input) return curve[0].output;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1], b = curve[i];
    if (input <= b.input) {
      const t = (input - a.input) / (b.input - a.input || 1);
      return a.output + (b.output - a.output) * t;
    }
  }
  return curve.at(-1)?.output ?? input;
}

export type MachineRead = {
  projector: Projector;
  inside: number;
  occluded: number;
  black: number;
  blackLevel: number;
  coverage: number;
  light: number;
};

/** 机器对区域九点采样的读数：覆盖、遮挡、黑电平累计、是否真的照亮。 */
export function readMachine(projector: Projector, surfaceId: string, samples: SamplePoint[], withAnnex: boolean): MachineRead {
  const covered = samples.filter(sample => {
    const p = projector.rect;
    return sample.wall.x >= p.u && sample.wall.x <= p.u + p.width
      && sample.wall.y >= p.v && sample.wall.y <= p.v + p.height;
  });
  const inside = covered.length;
  const occluded = covered.filter(sample => isOccluded(projector.position, sample.point, withAnnex)).length;
  const visible = inside - occluded;
  const blackLevel = projector.black.reduce((sum, value) => sum + value, 0) / projector.black.length;
  const share = samples.length ? visible / samples.length : 0;
  const black = share * blackLevel;
  const coverage = inside / samples.length;
  const light = share * responseAt(projector, IMAGE_LUMINANCE);
  return { projector, inside, occluded, black, blackLevel, coverage, light };
}
