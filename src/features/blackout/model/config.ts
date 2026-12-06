import type { BlackoutConfig } from '../../../shared/document';
import type { MarkMap } from './rehearsal';

export const initialBlackout: BlackoutConfig = {
  start: 8.2,
  end: 9,
  nextCueId: 'finale',
  shiftEarly: 1.6,
  shiftLate: 1.2,
  closeLead: .8,
  openLead: .6,
  followCue: false,
};

/** 排练默认标记：主墙与门洞必须黑，门楣和第三扇高窗仍需保留细边。 */
export const initialMarks: MarkMap = {
  'wall-pattern': 'black',
  'door-pattern': 'black',
  'frieze-pattern': 'lit',
  'light-3': 'lit',
};
