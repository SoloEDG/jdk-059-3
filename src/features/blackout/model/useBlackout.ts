import { useMemo, useState } from 'react';
import type { BlackoutConfig, Cue, Region, RegionMark } from '../../../shared/document';
import { initialBlackout, initialMarks } from './config';
import { evaluateRehearsal, frameAt, segmentsOf } from './rehearsal';
import type { AssignmentMap, MarkMap, Plan } from './rehearsal';

export function useBlackout(cues: Cue[], regions: Region[], withAnnex: boolean, time: number) {
  const [config, setConfig] = useState<BlackoutConfig>(initialBlackout);
  const [marks, setMarks] = useState<MarkMap>(initialMarks);
  const [assignments, setAssignments] = useState<AssignmentMap>({});
  const [showOverlay, setShowOverlay] = useState(true);
  const [variant, setVariant] = useState<'base' | 'early' | 'late'>('base');

  const plans = useMemo<Plan[]>(() => (['base', 'early', 'late'] as const).map(variant =>
    evaluateRehearsal({ cues, regions, marks, config, withAnnex, assignments, variant }),
  ), [cues, regions, marks, config, withAnnex, assignments]);

  const base = plans[0];
  const selected = plans.find(plan => plan.variant === variant) ?? base;
  const frame = useMemo(() => frameAt(selected, time), [selected, time]);
  const segments = useMemo(() => segmentsOf(selected, config), [selected, config]);
  const nextCue = cues.find(cue => cue.id === config.nextCueId);

  function patchConfig(key: keyof BlackoutConfig, value: number | string) {
    setConfig(current => ({ ...current, [key]: value }));
  }
  function toggleFollow(value: boolean) {
    setConfig(current => ({ ...current, followCue: value }));
  }
  function cycleMark(region: Region) {
    const marksOrder: RegionMark[] = ['free', 'black', 'lit'];
    const current = marks[region.id] ?? 'free';
    const next = marksOrder[(marksOrder.indexOf(current) + 1) % marksOrder.length];
    setMarks(map => {
      const copy = { ...map };
      if (next === 'free') delete copy[region.id];
      else copy[region.id] = next;
      return copy;
    });
  }
  function markAll(kind: RegionMark | 'clear') {
    if (kind === 'clear') return setMarks({});
    const next: MarkMap = {};
    for (const region of regions) if (region.surfaceId !== 'wall') next[region.id] = kind;
    setMarks(next);
  }
  function assign(regionId: string, projectorId: string) {
    setAssignments(map => {
      const copy = { ...map };
      if (projectorId) copy[regionId] = projectorId;
      else delete copy[regionId];
      return copy;
    });
  }
  function nextCueFor(cue: Cue | undefined) {
    if (!cue) return;
    patchConfig('nextCueId', cue.id);
  }
  return {
    config, marks, assignments, plans, base, selected, variant, setVariant, frame, segments, nextCue, showOverlay,
    setShowOverlay, patchConfig, toggleFollow, cycleMark, markAll, assign, nextCueFor,
    markOf: (region: Region): RegionMark => marks[region.id] ?? 'free',
  };
}

export type Rehearsal = ReturnType<typeof useBlackout>;
