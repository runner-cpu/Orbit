import type { CameraRig } from './camera';
import type { Globe } from './globe';
import type { ScrollStory } from './scrollStory';
import { placeIcons } from './icons';

const get = (id: string) => document.getElementById(id)!;
const button = (id: string) => get(id) as HTMLButtonElement;
let timeout = 0;
export function message(text: string) {
  const el = get('view-message');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(timeout);
  timeout = window.setTimeout(() => { el.hidden = true; }, 3200);
}

export function setIcon(el: HTMLElement, icon: string, label: string) {
  el.title = label;
  el.setAttribute('aria-label', label);
  el.querySelector<HTMLElement>('i')!.dataset.icon = icon;
  placeIcons(el);
}

export function mountControls(opts: {
  rig: CameraRig;
  globe: Globe;
  story: ScrollStory;
  steps: { id: string }[];
  starts: number[];
  stars: (v: boolean) => void;
  paths: (v: boolean) => void;
  toggleSpin: () => void;
  openMethods: () => void;
}) {
  const { rig, story, steps, starts } = opts;
  placeIcons();
  button('zoom-in').onclick = () => rig.zoomBy(.8);
  button('zoom-out').onclick = () => rig.zoomBy(1.25);
  button('recenter').onclick = () => rig.resetView();
  button('spin-toggle').onclick = opts.toggleSpin;
  const full = button('full-screen');
  full.hidden = !document.fullscreenEnabled;
  full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { message('浏览器未允许进入全屏。'); }
  };
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) setIcon(full, 'arrows-in', '退出全屏');
    else setIcon(full, 'arrows-out', '全屏');
  });
  const layers = get('layers'), menu = get('stage-ticks');
  const panels = [[layers, button('layers-toggle')], [menu, button('chapter-open')]] as const;
  for (const [panel, trigger] of panels) {
    function setOpen(open: boolean) {
      panel.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
      if (open && panel === menu) {
        const current = panel.querySelector<HTMLElement>('[data-state="active"]');
        if (current) panel.scrollTop = current.offsetTop - panel.clientHeight / 2;
      }
    }
    trigger.onclick = () => setOpen(panel.hidden);
    if (panel === menu) panel.onclick = () => setOpen(false);
    document.addEventListener('click', e => {
      if (!(e.target instanceof Node) || trigger.contains(e.target) || panel.contains(e.target)) return;
      setOpen(false);
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !panel.hidden) {
        e.preventDefault();
        setOpen(false);
        trigger.focus();
      }
    }, true);
  }
  layers.addEventListener('change', e => {
    if (!(e.target instanceof HTMLInputElement)) return;
    const { name, checked } = e.target;
    if (name === 'stars') opts.stars(checked);
    else if (name === 'paths') opts.paths(checked);
    else if (name === 'relief' || name === 'clouds' || name === 'grid') {
      opts.globe.setLayer(name, checked);
      if (name === 'relief') {
        const clouds = layers.querySelector<HTMLInputElement>('[name=clouds]')!;
        clouds.disabled = !checked || clouds.dataset.unavailable === 'true';
      }
    }
  });
  const jump = (n: number) => {
    if (n === steps.length) opts.openMethods();
    else if (steps[n]) story.goTo(steps[n].id);
  };
  button('chapter-prev').onclick = () => jump(document.body.classList.contains('in-methods') ? steps.length - 1 : story.state.index - 1);
  button('chapter-next').onclick = () => jump(story.state.index + 1);
  button('read-start').onclick = () => jump(1);
  const chapters = ['轨道现状', '数量增长', '风云一号 C', '相撞之后', '碎片寿命'].map((text, i) => {
    const b = document.createElement('button');
    b.innerHTML = `<span class="mono">0${i+1}</span><span>${text}</span>`;
    b.setAttribute('aria-label', `第${i+1}章 ${text}`);
    b.onclick = () => jump(starts[i]);
    get('chapters').append(b);
    return b;
  });
  let last = -1;
  story.onStep(({ index, id }) => {
    if (last === index) return;
    last = index;
    document.body.dataset.step = id;
    get('step-number').textContent = `${String(index + 1).padStart(2,'0')} / ${steps.length}`;
    button('chapter-prev').disabled = index === 0;
    button('chapter-next').title = index === steps.length - 1 ? '数据与方法' : '下一步';
    chapters.forEach((b, i) => {
      if (index >= starts[i] && index < (starts[i+1] ?? steps.length)) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
  });
}
