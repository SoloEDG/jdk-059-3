import type { BlackoutConfig, Cue, Projector, Region, RegionMark, Surface } from '../../../shared/document';
import { facade } from '../../facade';
import { LEAK_LIMIT, LIT_TARGET, SHOW_END, apertureTransmission, sampleRegion } from '../lib/geometry';
import { projectors, readMachine } from './rig';
import type { MachineRead, SamplePoint } from './rig';

export type ConflictKind = 'leak' | 'dim' | 'occlusion' | 'shutter' | 'overlap';
export type Conflict = { id: string; kind: ConflictKind; target: string; detail: string };

export type RegionPlan = {
  region: Region;
  mark: RegionMark;
  samples: number;
  reads: MachineRead[];
  chosen: MachineRead[];
  leak: number;
  light: number;
  deficit: number;
  shade: string;
  status: 'ok' | 'leak' | 'dim' | 'free' | 'overlap';
  note: string;
  leaksBy: { short: string; id: string; amount: number }[];
};

export type OpenInterval = { from: number; to: number };

export type MachinePlan = {
  projector: Projector;
  servesLit: string[];
  servesNext: boolean;
  /** 机器在时间轴上的出光区间（-Infinity 表示开场即开，Infinity 表示演后仍开）。 */
  openIntervals: OpenInterval[];
  openFraction: number;
  closeCommand: number;
  fullyClosed: number;
  openCommand: number | null;
  fullyOpen: number | null;
  leaksInto: string[];
  note: string;
};

export type Plan = {
  variant: 'base' | 'early' | 'late';
  label: string;
  shift: number;
  start: number;
  end: number;
  nextCue?: Cue;
  nextRegion?: Region;
  nextStart: number;
  nextEnd: number;
  machines: MachinePlan[];
  regions: RegionPlan[];
  conflicts: Conflict[];
  peakLeak: number;
  dimTotal: number;
  feasible: boolean;
};

export type Frame = {
  time: number;
  open: string[];
  regions: { region: Region; mark: RegionMark; leak: number; light: number; status: RegionPlan['status'] }[];
};

export type MarkMap = Record<string, RegionMark>;
export type AssignmentMap = Record<string, string>;

export type Segment = {
  from: number;
  to: number;
  label: string;
  open: string[];
  leak: number;
  dim: number;
  bad: string[];
};

const surfaceOf = (id: string) => facade.find(surface => surface.id === id);

function apertureCut(surface: Surface | undefined): number {
  return surface ? apertureTransmission(surface.id) : 1;
}

export function regionReads(region: Region, withAnnex: boolean) {
  const surface = surfaceOf(region.surfaceId);
  if (!surface) return { samples: [] as SamplePoint[], reads: [] as MachineRead[] };
  const samples = sampleRegion(surface, region);
  const reads = projectors.map(projector => readMachine(projector, region.surfaceId, samples, withAnnex))
    .filter(read => read.inside > 0);
  return { samples, reads };
}

function scoreRead(read: MachineRead, blackRegions: RegionPlan[]): number {
  const penalty = blackRegions.reduce((sum, plan) => {
    const hit = plan.reads.find(item => item.projector.id === read.projector.id);
    return sum + (hit ? hit.black : 0);
  }, 0) * 3.2;
  return read.light - penalty;
}

/** 给“仍应照亮”的区域配机：优先亮度高、对必黑区域污染小的机器，可手动指定。 */
function chooseForLit(reads: MachineRead[], blackRegions: RegionPlan[], forced?: string) {
  if (forced) {
    const picked = reads.find(read => read.projector.id === forced);
    return picked ? [picked] : [];
  }
  const viable = reads.filter(read => read.inside - read.occluded > 0);
  const chosen: MachineRead[] = [];
  let light = 0;
  for (const read of viable.slice().sort((a, b) => scoreRead(b, blackRegions) - scoreRead(a, blackRegions))) {
    if (light >= LIT_TARGET) break;
    chosen.push(read);
    light += read.light;
  }
  return chosen;
}

function overlapLength(intervals: OpenInterval[], from: number, to: number): number {
  return intervals.reduce((sum, interval) => {
    const lo = Math.max(from, interval.from);
    const hi = Math.min(to, interval.to);
    return sum + Math.max(0, hi - lo);
  }, 0);
}

function isOpenAt(machine: MachinePlan, time: number): boolean {
  return machine.openIntervals.some(interval => time >= interval.from && time < interval.to);
}

export function evaluateRehearsal(input: {
  cues: Cue[];
  regions: Region[];
  marks: MarkMap;
  config: BlackoutConfig;
  withAnnex: boolean;
  assignments: AssignmentMap;
  variant?: Plan['variant'];
}): Plan {
  const { cues, regions, marks, config, withAnnex, assignments } = input;
  const variant = input.variant ?? 'base';
  const shift = variant === 'early' ? -config.shiftEarly : variant === 'late' ? config.shiftLate : 0;
  const windowShift = config.followCue ? shift : 0;
  const start = Math.max(0, Math.min(SHOW_END - .2, config.start + windowShift));
  const end = Math.max(start + .1, Math.min(SHOW_END, config.end + windowShift));
  const label = variant === 'early' ? '提示提前 ' + config.shiftEarly.toFixed(1) + ' 秒'
    : variant === 'late' ? '提示延后 ' + config.shiftLate.toFixed(1) + ' 秒' : '原定场次';
  const nextCue = cues.find(cue => cue.id === config.nextCueId);
  const nextRegion = nextCue ? regions.find(region => region.id === nextCue.regionId) : undefined;
  const nextStart = nextCue ? Math.max(0, nextCue.start + shift) : end;
  const nextEnd = nextCue ? Math.min(SHOW_END, Math.max(nextStart + .1, nextCue.end + shift)) : end;

  const bundles = new Map<string, { samples: SamplePoint[]; reads: MachineRead[] }>();
  for (const region of regions) bundles.set(region.id, regionReads(region, withAnnex));

  const conflicts: Conflict[] = [];
  const marked = regions.filter(region => (marks[region.id] ?? 'free') !== 'free');

  const blackPlans: RegionPlan[] = marked
    .filter(region => marks[region.id] === 'black')
    .map(region => {
      const bundle = bundles.get(region.id)!;
      return {
        region, mark: 'black' as const, samples: bundle.samples.length, reads: bundle.reads,
        chosen: [], leak: 0, light: 0, deficit: 0, shade: '#c0563f', status: 'ok' as const, note: '', leaksBy: [],
      };
    });

  const litPlans: RegionPlan[] = marked
    .filter(region => marks[region.id] === 'lit')
    .map(region => {
      const bundle = bundles.get(region.id)!;
      const chosen = chooseForLit(bundle.reads, blackPlans, assignments[region.id]);
      return {
        region, mark: 'lit' as const, samples: bundle.samples.length, reads: bundle.reads, chosen,
        leak: 0, light: 0, deficit: 0, shade: chosen[0]?.projector.shade ?? '#d8a15a',
        status: 'ok' as const, note: '', leaksBy: [],
      };
    });

  const nextBundle = nextRegion ? bundles.get(nextRegion.id) : undefined;
  const nextChosen = nextRegion && nextBundle
    ? chooseForLit(nextBundle.reads, blackPlans, assignments[nextRegion.id])
    : [];

  // 每台机器的光闸时序：关闸指令、机械闭合延迟、为下一提示开闸的延迟都算进去。
  const windowLength = Math.max(.05, end - start);
  const machines: MachinePlan[] = projectors.map(projector => {
    const servesLit = litPlans.filter(plan => plan.chosen.some(read => read.projector.id === projector.id))
      .map(plan => plan.region.name);
    const servesNext = nextChosen.some(read => read.projector.id === projector.id);
    const closeCommand = start - config.closeLead;
    const fullyClosed = closeCommand + projector.shutter.close;
    const openCommand = nextStart - config.openLead;
    const fullyOpen = openCommand + projector.shutter.open;

    let openIntervals: OpenInterval[];
    let note: string;
    if (servesLit.length) {
      openIntervals = [{ from: -Infinity, to: Infinity }];
      note = '全程常开 · 服务 ' + servesLit.join('、');
    } else if (servesNext) {
      if (openCommand < fullyClosed) {
        // 重新开闸要早于完全关闸：来不及闭合就又要亮，只能整段开。
        openIntervals = [{ from: -Infinity, to: Infinity }];
        note = '为标识开闸早于完全关闸（' + fullyClosed.toFixed(2) + 's），黑场窗口内整段开';
      } else {
        openIntervals = [{ from: -Infinity, to: fullyClosed }, { from: openCommand, to: Infinity }];
        note = '关闸 ' + closeCommand.toFixed(2) + 's 后开闸 ' + openCommand.toFixed(2) + 's';
      }
    } else {
      openIntervals = [{ from: -Infinity, to: fullyClosed }];
      note = '关闸 ' + closeCommand.toFixed(2) + 's，' + fullyClosed.toFixed(2) + 's 全闭';
    }
    const openFraction = overlapLength(openIntervals, start, end) / windowLength;
    const leaksInto = blackPlans.filter(plan => plan.reads.some(read => read.projector.id === projector.id))
      .map(plan => plan.region.name);
    if (leaksInto.length && openFraction > .02) note += ' · 窗口内 ' + Math.round(openFraction * 100) + '% 时间在漏';
    return {
      projector, servesLit, servesNext, openIntervals, openFraction, closeCommand, fullyClosed,
      openCommand: servesNext ? openCommand : null, fullyOpen: servesNext ? fullyOpen : null, leaksInto, note,
    };
  });

  // 黑区漏光：取普通机器全闭之前的最坏时刻，再叠加常开机器。
  const probeTimes: number[] = [];
  for (const machine of machines) {
    for (const t of [machine.closeCommand, machine.fullyClosed, machine.openCommand, machine.fullyOpen]) {
      if (t !== null && t >= start && t <= end) probeTimes.push(t);
    }
  }
  const probes = [...new Set([start, end, ...probeTimes])];
  const probeMidpoints = [start, ...probes.slice(1).map((t, i) => (t + probes[i]) / 2), end];

  for (const plan of blackPlans) {
    const cut = apertureCut(surfaceOf(plan.region.surfaceId));
    let peak = 0;
    let peakOpen: Set<string> = new Set();
    for (const probe of probeMidpoints) {
      const openIds = new Set(machines.filter(machine => isOpenAt(machine, probe)).map(machine => machine.projector.id));
      const amount = plan.reads.filter(read => openIds.has(read.projector.id))
        .reduce((sum, read) => sum + read.black * cut, 0);
      if (amount > peak + 1e-9) {
        peak = amount;
        peakOpen = openIds;
      }
    }
    plan.leak = peak;
    plan.leaksBy = plan.reads.filter(read => peakOpen.has(read.projector.id))
      .map(read => ({ short: read.projector.short, id: read.projector.id, amount: read.black * cut }))
      .filter(item => item.amount > .0005);
    const surface = surfaceOf(plan.region.surfaceId);
    plan.note = plan.reads.length === 0 ? '没有机器覆盖，无法主动压黑'
      : plan.leak <= .0005 ? '全部压黑'
      : '最坏时刻仍有 ' + plan.leaksBy.map(item => item.short).join(' ') + ' 在漏';
    if (plan.reads.length > 0 && plan.leak > LEAK_LIMIT) {
      plan.status = 'leak';
      conflicts.push({
        id: 'leak-' + plan.region.id, kind: 'leak', target: plan.region.name,
        detail: '最坏时漏光 ' + pct(plan.leak) + '，超过可接受 ' + pct(LEAK_LIMIT) + '；'
          + plan.leaksBy.map(item => item.short + ' ' + pct(item.amount)).join('，'),
      });
    }
    if (surface && surface.id === 'door' && plan.leak > 0) plan.note += ' · 门洞全开口';
    if (surface && surface.id.startsWith('window') && plan.leak > 0) plan.note += ' · 玻璃只透 22%';
  }

  // 亮区：亮度是否补得回，遮挡是否吃掉了招牌细边。
  for (const plan of litPlans) {
    plan.light = plan.chosen.reduce((sum, read) => sum + read.light, 0);
    plan.deficit = Math.max(0, LIT_TARGET - plan.light);
    const blocked = plan.chosen.reduce((sum, read) => sum + read.occluded, 0);
    if (plan.chosen.length === 0) {
      plan.status = 'dim';
      plan.note = assignments[plan.region.id] ? '指派的机器不覆盖此区域' : '没有机器能照到此区域';
      conflicts.push({ id: 'dim-' + plan.region.id, kind: 'dim', target: plan.region.name,
        detail: (assignments[plan.region.id] ? '指派的机器不覆盖此区域；' : '') + '整块补不回亮度，需换机或重调画面分配' });
    } else if (plan.deficit > .001) {
      plan.status = 'dim';
      const alternatives = plan.reads.filter(read => !plan.chosen.some(pick => pick.projector.id === read.projector.id));
      conflicts.push({
        id: 'dim-' + plan.region.id, kind: blocked > 0 ? 'occlusion' : 'dim', target: plan.region.name,
        detail: '只补到 ' + Math.round(plan.light / LIT_TARGET * 100) + '%，差 ' + pct(plan.deficit)
          + (blocked ? '；立柱或挡板遮住 ' + blocked + ' 个采样点' : alternatives.length
            ? '；可加机 ' + alternatives.map(read => read.projector.short).join(' ') + ' 仍不够，需扩光斑' : ''),
      });
    } else {
      plan.note = '由 ' + plan.chosen.map(read => read.projector.short).join('+') + ' 保持 '
        + Math.round(plan.light / LIT_TARGET * 100) + '%';
    }
  }

  // 下一提示（开场标识）的光闸时机。
  if (nextRegion) {
    if (nextChosen.length === 0) {
      conflicts.push({ id: 'next-none', kind: 'dim', target: nextRegion.name, detail: '开场标识没有可分配机器' });
    }
    for (const read of nextChosen) {
      const machine = machines.find(item => item.projector.id === read.projector.id)!;
      const cut = apertureCut(surfaceOf(nextRegion.surfaceId));
      if (machine.servesLit.length) {
        conflicts.push({
          id: 'next-busy-' + read.projector.id, kind: 'overlap', target: machine.projector.name,
          detail: '已用于保持 ' + machine.servesLit.join('、') + '，光闸必须常开；标识与已亮区域无法分开，'
            + '且该区黑电平 ' + pct(read.black) + ' 会带进标识',
        });
        continue;
      }
      if (nextStart > start + .02 && nextStart < end - .02) {
        conflicts.push({
          id: 'next-overlap-' + read.projector.id, kind: 'shutter', target: machine.projector.name,
          detail: '标识起点 ' + nextStart.toFixed(1) + 's 落在黑场窗口内（' + start.toFixed(1) + '–'
            + end.toFixed(1) + 's）：要整幅出现就得窗口后段仍开，漏光 ' + pct(read.black * cut),
        });
      }
      if (nextStart < start - .02) {
        if (!conflicts.some(item => item.id === 'next-early')) conflicts.push({
          id: 'next-early', kind: 'shutter', target: nextRegion.name,
          detail: '标识 ' + nextStart.toFixed(1) + 's 就出现，早于黑场起点 ' + start.toFixed(1)
            + 's；标识先亮再被压黑，入场顺序需重排',
        });
      }
      if (machine.openCommand !== null && machine.fullyOpen !== null && machine.fullyOpen > nextStart + .0001) {
        conflicts.push({
          id: 'next-late-' + read.projector.id, kind: 'shutter', target: machine.projector.name,
          detail: '开闸指令 ' + machine.openCommand.toFixed(1) + 's 起，' + machine.projector.shutter.open.toFixed(2)
            + 's 后才全开（' + machine.fullyOpen.toFixed(1) + 's），标识只露半截；开闸提前量需 ≥ '
            + machine.projector.shutter.open.toFixed(2) + 's',
        });
      }
      if (machine.openCommand !== null && machine.openCommand < end && machine.openCommand >= start) {
        conflicts.push({
          id: 'next-tail-' + read.projector.id, kind: 'leak', target: machine.projector.name,
          detail: '为标识开闸发生在黑场尾段（' + machine.openCommand.toFixed(1) + 's），'
            + '从开闸到窗口结束整段出黑电平，标识渐进露出而非整幅出现',
        });
      }
    }
  }

  const peakLeak = blackPlans.reduce((sum, plan) => sum + plan.leak, 0);
  const dimTotal = litPlans.reduce((sum, plan) => sum + plan.deficit, 0);
  return {
    variant, label, shift, start, end, nextCue, nextRegion, nextStart, nextEnd, machines,
    regions: [...blackPlans, ...litPlans], conflicts, peakLeak, dimTotal, feasible: conflicts.length === 0,
  };
}

/** 排练预览：把“下一提示”整体挪动，其余提示保持不动。 */
export function shiftedCues(cues: Cue[], config: BlackoutConfig, variant: 'base' | 'early' | 'late'): Cue[] {
  const shift = variant === 'early' ? -config.shiftEarly : variant === 'late' ? config.shiftLate : 0;
  if (!shift) return cues;
  return cues.map(cue => cue.id === config.nextCueId
    ? { ...cue, start: Math.max(0, cue.start + shift), end: Math.min(SHOW_END, Math.max(0, cue.end + shift)) }
    : cue);
}

function pct(value: number): string {
  return (value * 100).toFixed(1) + '%';
}

/** 任意时刻的快照：哪台仍在开、黑区实际漏多少、亮区补回多少。 */
export function frameAt(plan: Plan, time: number): Frame {
  const openMachines = plan.machines.filter(machine => isOpenAt(machine, time));
  const openIds = new Set(openMachines.map(machine => machine.projector.id));
  const open = openMachines.map(machine => machine.projector.short);
  return {
    time,
    open,
    regions: plan.regions.map(region => {
      const cut = apertureCut(surfaceOf(region.region.surfaceId));
      const leak = region.mark === 'black'
        ? region.reads.filter(read => openIds.has(read.projector.id))
          .reduce((sum, read) => sum + read.black * cut, 0) : 0;
      return { region: region.region, mark: region.mark, leak, light: region.light, status: region.status };
    }),
  };
}

function probeEdges(plan: Plan, start: number, end: number): number[] {
  const times = new Set<number>([start, end, plan.nextStart, plan.nextEnd]);
  for (const machine of plan.machines) {
    for (const t of [machine.closeCommand, machine.fullyClosed, machine.openCommand, machine.fullyOpen]) {
      if (t !== null && t >= 0 && t <= SHOW_END) times.add(Math.round(t * 10) / 10);
    }
  }
  return [...times].sort((a, b) => a - b).filter(t => t >= 0 && t <= SHOW_END);
}

/** 逐段检查：把窗口按光闸动作切成几段，逐段给出仍开着的机器、漏光与补不回的区域。 */
export function segmentsOf(plan: Plan, config: BlackoutConfig): Segment[] {
  const sorted = probeEdges(plan, plan.start, plan.end);
  let lo = plan.start, hi = Math.max(plan.end, plan.nextStart);
  for (const machine of plan.machines) {
    lo = Math.min(lo, machine.closeCommand);
    hi = Math.max(hi, machine.fullyClosed);
    if (machine.fullyOpen !== null) hi = Math.max(hi, machine.fullyOpen);
  }
  lo = Math.max(0, lo - .3);
  hi = Math.min(SHOW_END, hi + .3);
  const scoped = sorted.filter(t => t >= lo && t <= hi);
  if (scoped[0] !== lo) scoped.unshift(lo);
  if (scoped.at(-1) !== hi) scoped.push(hi);
  const out: Segment[] = [];
  for (let i = 0; i < scoped.length - 1; i++) {
    const from = scoped[i], to = scoped[i + 1];
    if (to - from < .05) continue;
    const probes = [from + .01, (from + to) / 2, to - .01].filter(t => t >= from && t <= to);
    let open: string[] = [];
    let leak = 0;
    for (const probe of probes) {
      const openMachines = plan.machines.filter(machine => isOpenAt(machine, probe));
      const openIds = new Set(openMachines.map(machine => machine.projector.id));
      const amount = plan.regions.filter(region => region.mark === 'black').reduce((sum, region) => {
        const cut = apertureCut(surfaceOf(region.region.surfaceId));
        return sum + region.reads.filter(read => openIds.has(read.projector.id))
          .reduce((inner, read) => inner + read.black * cut, 0);
      }, 0);
      if (amount > leak + 1e-9) {
        leak = amount;
        open = openMachines.map(machine => machine.projector.short);
      }
    }
    const dims = plan.regions.filter(region => region.mark === 'lit' && region.light < LIT_TARGET)
      .map(region => ({ name: region.region.name, amount: LIT_TARGET - region.light }));
    const dim = dims.reduce((sum, item) => sum + item.amount, 0);
    const leaks = plan.regions.filter(region => region.mark === 'black').map(region => {
      const cut = apertureCut(surfaceOf(region.region.surfaceId));
      const openIds = new Set(plan.machines.filter(machine => isOpenAt(machine, (from + to) / 2))
        .map(machine => machine.projector.id));
      const amount = region.reads.filter(read => openIds.has(read.projector.id))
        .reduce((sum, read) => sum + read.black * cut, 0);
      return { name: region.region.name, amount };
    }).filter(item => item.amount > .002);
    out.push({
      from, to, label: from.toFixed(1) + '–' + to.toFixed(1) + 's', open, leak, dim,
      bad: [...leaks.map(item => item.name + ' 漏 ' + pct(item.amount)),
        ...dims.map(item => item.name + ' 补不回 ' + pct(item.amount))],
    });
  }
  return out;
}

export function reportOf(plans: Plan[], config: BlackoutConfig, marks: MarkMap, regions: Region[]): string {
  const lines: string[] = [];
  lines.push('幕面 · 黑场光闸排练单');
  lines.push('黑场窗口 ' + plans[0].start.toFixed(1) + '–' + plans[0].end.toFixed(1) + 's；'
    + '关闸提前 ' + config.closeLead.toFixed(1) + 's，开闸提前 ' + config.openLead.toFixed(1) + 's');
  lines.push('必须黑：' + (regions.filter(r => marks[r.id] === 'black').map(r => r.name).join('、') || '无'));
  lines.push('仍应照亮：' + (regions.filter(r => marks[r.id] === 'lit').map(r => r.name).join('、') || '无'));
  lines.push('');
  for (const plan of plans) {
    lines.push('【' + plan.label + '】' + (plan.feasible ? '可执行' : plan.conflicts.length + ' 处无法同时满足'));
    lines.push('  下一提示 ' + plan.nextStart.toFixed(1) + '–' + plan.nextEnd.toFixed(1) + 's，标识区域 '
      + (plan.nextRegion?.name ?? '—') + '；窗口最坏漏光 ' + pct(plan.peakLeak));
    for (const machine of plan.machines) {
      const action = machine.servesLit.length ? '保持开'
        : machine.servesNext ? '关闸 ' + fmt(machine.closeCommand) + ' / 开闸 ' + fmt(machine.openCommand)
        : '关闸 ' + fmt(machine.closeCommand) + '（' + fmt(machine.fullyClosed) + ' 全闭）';
      lines.push('  ' + machine.projector.short + ' ' + machine.projector.name + '：' + action
        + (machine.leaksInto.length ? '；覆盖 ' + machine.leaksInto.join('、') : ''));
    }
    for (const conflict of plan.conflicts) lines.push('  ! ' + conflict.target + '：' + conflict.detail);
    lines.push('');
  }
  lines.push('无法同时满足：');
  const impossible = plans.filter(plan => !plan.feasible);
  if (!impossible.length) lines.push('  两组场次均可执行。');
  else for (const conflict of impossible[0].conflicts) {
    lines.push('  ' + conflict.target + '（' + impossible[0].label + '）：' + conflict.detail);
  }
  return lines.join('\n');
}

function fmt(value: number | null): string {
  return value === null ? '—' : value.toFixed(2) + 's';
}
