import { AlertTriangle, CalendarClock, Download, Lightbulb, Power, TimerReset } from 'lucide-react';
import type { Artwork, Cue, Region } from '../../../shared/document';
import { SHOW_LENGTH } from '../../../shared/document';
import { regionReads } from '../model/rehearsal';
import type { Plan } from '../model/rehearsal';
import type { Rehearsal } from '../model/useBlackout';
import { useBlackoutReport } from '../lib/report';

const markLabel: Record<string, string> = { free: '自由', black: '必须黑', lit: '仍照亮' };
const kindLabel: Record<string, string> = {
  leak: '漏光', dim: '补不回', occlusion: '遮挡', shutter: '光闸', overlap: '冲突',
};

export function BlackoutPanel({ rehearsal, regions, cues, artworks, time, seek, withAnnex, setAnnex }: {
  rehearsal: Rehearsal;
  regions: Region[];
  cues: Cue[];
  artworks: Artwork[];
  time: number;
  seek: (v: number) => void;
  withAnnex: boolean;
  setAnnex: (on: boolean) => void;
}) {
  const { config, marks: map, plans, base, selected, variant, setVariant, segments, nextCue, markOf, patchConfig,
    cycleMark, markAll, assign, nextCueFor } = rehearsal;
  const drama = regions.filter(region => region.surfaceId !== 'wall' || map[region.id]);
  const markedRegions = regions.filter(region => markOf(region) !== 'free');
  const cueOfRegion = (regionId: string) => cues.find(cue => cue.regionId === regionId);
  const conflicts = selected.conflicts;
  const early = plans[1], late = plans[2];
  const report = useBlackoutReport(plans, config, map, regions);

  return <section className="panel blackout-panel" aria-labelledby="blackout-heading">
    <div className="section-heading"><h2 id="blackout-heading">黑场排练</h2>
      <div className="marking-actions">
        <button className="subtle" aria-pressed={rehearsal.showOverlay} onClick={()=>rehearsal.setShowOverlay(!rehearsal.showOverlay)}>
          <Lightbulb size={14}/>立面标注
        </button>
        <button className="subtle" onClick={report.copy}><Download size={14}/>排练单</button>
      </div>
    </div>

    <div className="blackout-window">
      <div className="window-head"><TimerReset size={14}/><span>黑场窗口</span>
        <output>{base.start.toFixed(1)}–{base.end.toFixed(1)}s</output></div>
      <div className="range-stack">
        <WindowField label="关闸前提前" value={config.closeLead} min={0} max={2} suffix="s"
          set={v=>patchConfig('closeLead', v)}/>
        <WindowField label="开闸提前" value={config.openLead} min={0} max={2} suffix="s"
          set={v=>patchConfig('openLead', v)}/>
        <WindowField label="试排提前量" value={config.shiftEarly} min={.2} max={3} suffix="s"
          set={v=>patchConfig('shiftEarly', v)}/>
        <WindowField label="试排延后量" value={config.shiftLate} min={.2} max={3} suffix="s"
          set={v=>patchConfig('shiftLate', v)}/>
        <label className="annex-toggle"><input type="checkbox" checked={config.followCue}
          onChange={event=>rehearsal.toggleFollow(event.target.checked)}/>
          试排时窗口跟随标识一起移</label>
        <label className="select-field"><span>下一提示</span>
          <select aria-label="下一提示" value={config.nextCueId} onChange={event=>patchConfig('nextCueId', event.target.value)}>
            <option value="">（无）</option>
            {cues.slice().sort((a,b)=>a.start-b.start).map(cue=>{
              const region = regions.find(item=>item.id===cue.regionId);
              const material = artworks.find(item=>item.id===cue.artworkId);
              return <option key={cue.id} value={cue.id}>{cue.start.toFixed(1)}s · {region?.name} · {material?.name}</option>;
            })}
          </select>
        </label>
        <p className="quiet">主窗口随“关闸/开闸提前”调整；勾选跟随后可把窗口整体挪到另一时刻。</p>
      </div>
    </div>

    <div className="blackout-marking">
      <div className="marking-head"><span>区域排练标记</span>
        <div className="marking-actions">
          <button className="subtle" onClick={()=>markAll('black')}>全场压黑</button>
          <button className="subtle" onClick={()=>markAll('clear')}>清空</button>
        </div>
      </div>
      <ul className="mark-list">
        {drama.map(region=>{
          const mark = markOf(region);
          const cue = cueOfRegion(region.id);
          return <li key={region.id}>
            <button className={'mark-chip ' + mark} aria-label={region.name + ' · ' + markLabel[mark]}
              onClick={()=>cycleMark(region)}><i />{markLabel[mark]}</button>
            <button className="mark-name jump" title={cue?'跳到该区域提示':'该区域没有提示'}
              disabled={!cue} onClick={()=>cue&&seek(cue.start)}>{region.name}</button>
            {mark !== 'free' && <span className={'mark-light ' + (cue?'':'idle')}>{cue?cue.start.toFixed(1)+'s':'无提示'}</span>}
          </li>;
        })}
      </ul>
    </div>

    <div className="blackout-ops">
      <div className="ops-head"><span><CalendarClock size={13}/>两组场次</span>
        <span className="ops-hint">下一提示 {base.nextStart.toFixed(1)}s 起</span></div>
      {[base, early, late].map(plan=>{
        const arrow = plan.variant==='early'?'提前':plan.variant==='late'?'延后':'原定';
        return <article className={'plan-card ' + (plan.feasible?'ok':'bad') + (variant===plan.variant?' active':'')} key={plan.variant}>
          <button className="plan-pick" aria-pressed={variant===plan.variant} onClick={()=>setVariant(plan.variant)}>
            <strong>{arrow}{plan.variant==='base'?'': ' ' + Math.abs(plan.shift).toFixed(1) + 's'}</strong>
            <span>{plan.feasible?'可执行':plan.conflicts.length+' 处冲突'}</span>
          </button>
          <div className="plan-line"><span>标识 {plan.nextStart.toFixed(1)}–{plan.nextEnd.toFixed(1)}s</span>
            <span className={plan.peakLeak>0.045?'warn':''}>最坏漏光 {(plan.peakLeak*100).toFixed(1)}%</span></div>

        </article>;
      })}
    </div>

    <div className="machine-head"><span><Power size={13}/>光闸动作</span><span>{withAnnex?'含挡板遮挡':'仅立柱遮挡'}</span></div>
    <label className="annex-toggle"><input type="checkbox" checked={withAnnex} onChange={event=>setAnnex(event.target.checked)}/>
      临时挡板计入遮挡</label>
    <div className="ops-hint replay-note">正在回放：{selected.label}（点上方场次切换）</div>
    <ul className="machine-list">
      {selected.machines.map(machine=>{
        const p = machine.projector;
        return <li key={p.id}>
          <div className="machine-name"><i style={{background:p.shade}}/>{p.short}<span>{p.name}</span></div>
          <div className="shutter-track" aria-label={machine.note}>
            {machine.openIntervals.map((interval,index)=>{
              const from = Math.max(0, interval.from===Infinity?SHOW_LENGTH:interval.from);
              const to = Math.min(SHOW_LENGTH, interval.to===Infinity?SHOW_LENGTH:interval.to);
              return <i key={index} className="shutter-on" style={{
                left:from/SHOW_LENGTH*100+'%', width:Math.max(0,(to-from))/SHOW_LENGTH*100+'%', background:p.shade,
              }}/>;
            })}
            <i className="shutter-playhead" style={{left:time/SHOW_LENGTH*100+'%'}}/>
          </div>
          <span className={'machine-state ' + (machine.openIntervals.some(i=>time>=i.from&&time<i.to)?'open':'closed')}
            title={machine.note}>
            {machine.openIntervals.some(i=>time>=i.from&&time<i.to)?'开':'关'}
          </span>
        </li>;
      })}
    </ul>

    <div className="frame-readout">
      <div className="frame-head"><span>当前 {time.toFixed(1)}s 仍开着</span>
        <span>{rehearsal.frame.open.join(' ') || '全部关闭'}</span></div>
      {rehearsal.frame.regions.length===0 && <p className="quiet">尚无排练标记；在左侧区域上点标记后这里会显示实际漏光。</p>}
      {rehearsal.frame.regions.map(item=><div className="frame-row" key={item.region.id}>
        <span className={'tag ' + item.mark}>{item.mark==='black'?'必黑':item.mark==='lit'?'保留':'自由'}</span>
        <span className="frame-name">{item.region.name}</span>
        {item.mark==='black'
          ? <span className={item.leak>0.045?'value warn':'value'}>漏 {(item.leak*100).toFixed(1)}%</span>
          : <span className={item.light<0.46?'value warn':'value'}
              title={'实测 '+(item.light*100).toFixed(0)+'% / 目标 46%'}>补回 {Math.min(999,Math.round(item.light/0.46*100))}%</span>}
      </div>)}
    </div>

    <div className="segment-list">
      <div className="frame-head"><span>逐段检查</span><span>{segments.length} 段</span></div>
      {segments.map(segment=><button key={segment.label} className={'segment ' + (segment.bad.length?'bad':'ok')}
        onClick={()=>seek((segment.from+segment.to)/2)}>
        <span className="segment-time">{segment.label}</span>
        <span className="segment-open">{segment.open.join(' ')}</span>
        <span className="segment-bad">{segment.bad.length?segment.bad.join('；'):'无冲突'}</span>
      </button>)}
    </div>

    <div className="conflict-list">
      <div className="frame-head"><span><AlertTriangle size={13}/>无法同时满足</span><span>{conflicts.length} 项 · {selected.label}</span></div>
      {conflicts.length===0 && <p className="quiet">{selected.label}可执行。</p>}
      {conflicts.map(conflict=><article key={conflict.id} className={'conflict ' + conflict.kind}>
        <span className="conflict-kind">{kindLabel[conflict.kind]}</span>
        <strong>{conflict.target}</strong>
        <p>{conflict.detail}</p>
      </article>)}
      {markedRegions.length > 0 && <div className="assignment">
        <span>画面分配（可选）</span>
        {markedRegions.filter(region=>markOf(region)==='lit').map(region=>{
          const capable = base.regions.find(item=>item.region.id===region.id)?.reads ?? regionReads(region, withAnnex).reads;
          return <label className="select-field" key={region.id}>
            <span>{region.name}</span>
            <select aria-label={region.name+' 指派机器'} value={rehearsal.assignments[region.id] ?? ''}
              onChange={event=>assign(region.id, event.target.value)}>
              <option value="">自动择优</option>
              {capable.map(read=><option key={read.projector.id} value={read.projector.id}>
                {read.projector.short} · {read.projector.name}
              </option>)}
              {capable.length===0 && <option value="" disabled>无机器覆盖</option>}
            </select>
          </label>;
        })}
      </div>}
      <div className="report-status" role="status">{report.status}</div>
    <div className="next-hint">
        <span>下一提示</span>
        {nextCue ? <button className="subtle" onClick={()=>nextCueFor(nextCue)}>
          {regions.find(r=>r.id===nextCue.regionId)?.name} · {nextCue.start.toFixed(1)}s
        </button> : <span className="quiet">未选择</span>}
      </div>
    </div>
  </section>;
}

function WindowField({ label, value, min, max, suffix, set }: {
  label: string; value: number; min: number; max: number; suffix: string; set: (v:number)=>void;
}) {
 return <label className="range-field"><span>{label}</span>
    <output>{value.toFixed(1)}{suffix}</output>
    <input aria-label={label} type="range" min={min} max={max} step=".1" value={value ?? 0}
      onChange={event=>set(Number(event.target.value))}/>
  </label>;
}

