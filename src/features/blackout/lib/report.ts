import { useState } from 'react';
import type { BlackoutConfig, Region } from '../../../shared/document';
import { reportOf } from '../model/rehearsal';
import type { MarkMap, Plan } from '../model/rehearsal';

/** 生成排练单并允许一键复制，便于带到控制台现场。 */
export function useBlackoutReport(plans: Plan[], config: BlackoutConfig, marks: MarkMap, regions: Region[]) {
  const [status, setStatus] = useState('');
  async function copy() {
    const text = reportOf(plans, config, marks, regions);
    try {
      await navigator.clipboard.writeText(text);
      setStatus('排练单已复制到剪贴板');
    } catch {
      setStatus('剪贴板不可用，请手动抄写排练单');
    }
    setTimeout(() => setStatus(''), 2600);
  }
  return { copy, status, text: reportOf(plans, config, marks, regions) };
}
