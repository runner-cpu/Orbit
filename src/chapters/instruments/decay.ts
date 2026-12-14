/** 读数和条形都按风云一号 C 编目样本计算，条长表示相对快照时剩余的比例。 */
import { heldCount, remainingAt, survivors } from '../../core/decay';
import type { Instrument, InstrumentIntent, InstrumentPayload } from '../../core/instrument';
import { attachDrag, attachKeys, clamp01, el, pointerFraction } from '../../core/instrument';
import { int, pct } from '../../core/format';

const MAX_YEARS = 200;

export function createDecayInstrument(): Instrument {
  let root: HTMLElement;
  let track: HTMLElement;
  let handle: HTMLElement;
  let bandsHost: HTMLElement;
  let readHost: HTMLElement;
  let assumption: HTMLElement;
  let emitFn: (i: InstrumentIntent) => void;
  let dragging = false;
  let userYears: number | null = null;
  const rows: { fill: HTMLElement; count: HTMLElement }[] = [];
  let lastYear = -1;
  function paint(p: InstrumentPayload) {
    if (rows.length) return;
    bandsHost.setAttribute('aria-label', '风云一号 C 各近地点区间的剩余数，星号表示无法拟合，暂按数量不变计算');
    for (const b of p.figures.bandFigures) {
      const row = el('div', 'decay-band');
      row.classList.toggle('is-held', !b.estimated);
      const bar = el('span', 'decay-band-bar');
      const fill = el('span', 'decay-band-fill');
      const count = el('span', 'decay-band-value mono');
      bar.append(fill);
      row.append(el('span', 'decay-band-label mono', b.label), bar, count);
      bandsHost.append(row);
      rows.push({ fill, count });
    }
  }

  function sync(p: InstrumentPayload) {
    const years = Math.round(clamp01(p.horizon) * MAX_YEARS);
    const controlled = String(userYears !== null);
    if (years === lastYear && root.dataset.userDriven === controlled) return;
    lastYear = years;
    handle.style.left = `${years / MAX_YEARS * 100}%`;
    root.dataset.userDriven = controlled;
    track.setAttribute('aria-valuenow', String(years));
    const bands = p.figures.bandFigures;
    bands.forEach((b, index) => {
      const amount = survivors(b, years);
      const { fill, count } = rows[index];
      fill.style.width = `${b.alive ? amount / b.alive * 100 : 0}%`;
      count.textContent = `${int(amount)}${b.estimated ? '' : '*'}`;
    });
    const total = remainingAt(bands, years);
    const held = heldCount(bands);
    const stage = years ? `外推 ${years} 年` : '快照';
    const summary = `${stage} · 剩余 ${int(total)} 个`;
    const note = total && held ? `无法拟合的层按 ${int(held)} 个不变计，占 ${pct(100 * held / total)}%` : '';
    readHost.textContent = `风云一号 C · ${summary}`;
    assumption.hidden = !note;
    assumption.textContent = note ? `* ${note}` : '';
    track.setAttribute('aria-valuetext', note ? `${summary}。${note}` : summary);
  }

  return {
    id: 'decay',
    label: '风云一号 C · 分层剩余量',
    mount(host, emit) {
      emitFn = emit;
      root = el('div', 'instrument instrument-decay');
      root.setAttribute('role', 'group');
      root.setAttribute('aria-label', '时间滑块：拖动可把时间推进到 200 年内任一年');

      bandsHost = el('div', 'decay-bands');

      track = el('div', 'decay-track');
      track.tabIndex = 0;
      track.setAttribute('role', 'slider');
      track.setAttribute('aria-label', '时间推进年数');
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', String(MAX_YEARS));

      const rail = el('span', 'decay-rail');
      handle = el('span', 'decay-handle');
      handle.append(el('span', 'decay-handle-grip'));
      track.append(rail, handle);

      // 刻度：0 / 50 / 100 / 200
      const ticks = el('div', 'decay-ticks');
      for (const y of [0, 50, 100, 200]) {
        const t = el('span', 'decay-tick');
        t.style.left = `${((y / MAX_YEARS) * 100).toFixed(2)}%`;
        t.append(el('span', 'decay-tick-label mono', y === 0 ? '现在' : `${y}`));
        ticks.append(t);
      }

      readHost = el('p', 'instrument-read mono');
      readHost.setAttribute('aria-live', 'polite');

      assumption = el('p', 'decay-assumption');
      root.append(bandsHost, track, ticks, readHost, assumption, el('p', 'decay-note', '条长表示各层相对快照的剩余比例。'));
      host.append(root);

      const apply = (e: PointerEvent) => {
        const f = pointerFraction(e, track, 'x');
        userYears = Math.round(f * MAX_YEARS);
        track.setAttribute('aria-valuenow', String(userYears));
        emitFn({ kind: 'horizon', years: userYears });
      };
      attachDrag(track, apply, (d) => {
        dragging = d;
      });

      attachKeys(track, {
        step: (dir, big) => {
          const cur = Math.max(0, lastYear);
          userYears = Math.max(0, Math.min(MAX_YEARS, cur + dir * (big ? 25 : 5)));
          track.setAttribute('aria-valuenow', String(userYears));
          emitFn({ kind: 'horizon', years: userYears });
        },
        home: () => {
          userYears = 0;
          track.setAttribute('aria-valuenow', '0');
          emitFn({ kind: 'horizon', years: 0 });
        },
        end: () => {
          userYears = MAX_YEARS;
          track.setAttribute('aria-valuenow', String(MAX_YEARS));
          emitFn({ kind: 'horizon', years: MAX_YEARS });
        },
        reset: () => {
          userYears = null;
          emitFn({ kind: 'reset' });
        },
      });
    },
    update(p) {
      paint(p);
      sync(p);
    },
    setVisible(v) {
      root.hidden = !v;
    },
    resetUserState() {
      userYears = null;
      lastYear = -1;
    },
    get engaged() {
      return dragging;
    },
  };
}
