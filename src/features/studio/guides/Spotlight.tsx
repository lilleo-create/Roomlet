'use client';

import {useEffect, useId, useRef, useState, type CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {Compass} from 'lucide-react';
import {Button} from '@/components/ui';
import {guideConfig} from './model';

export type GuideStep = (ReturnType<typeof guideConfig>)['steps'][number];

export function topStudioDialog() {
  return Array.from(document.querySelectorAll<HTMLDialogElement>('dialog:modal:not(.sg-spotlight)')).at(-1);
}

export function findGuideAnchor(source: Element, anchor: string) {
  if (!source.isConnected || source.closest('dialog:not([open])')) return;
  for (const target of source.querySelectorAll<HTMLElement>('[data-guide="' + anchor + '"]')) {
    if (target.closest('dialog:not([open]), [hidden], [aria-hidden="true"]')) continue;
    const rect = target.getBoundingClientRect();
    if (rect.width && rect.height && getComputedStyle(target).visibility === 'visible') return target;
  }
}

type Frame = {left: number; top: number; width: number; height: number};
type Position = {hole?: Frame; panel?: Frame; arrow?: {x: number; y: number; up: boolean}};
const clamp = (number: number, min: number, max: number) => Math.min(Math.max(number, min), Math.max(min, max));

function measure(target: HTMLElement, panel: HTMLElement, safeArea: HTMLElement): Position {
  const viewport = window.visualViewport;
  const width = viewport?.width ?? window.innerWidth;
  const height = viewport?.height ?? window.innerHeight;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const safe = getComputedStyle(safeArea);
  const minX = left + 10 + parseFloat(safe.paddingLeft);
  const maxX = left + width - 10 - parseFloat(safe.paddingRight);
  const minY = top + 10 + parseFloat(safe.paddingTop);
  const maxY = top + height - 10 - parseFloat(safe.paddingBottom);
  const rect = target.getBoundingClientRect();
  const container = target.closest('dialog');
  const bounds = container?.getBoundingClientRect();
  const x = Math.max(left, rect.left - 5, bounds?.left ?? left);
  const y = Math.max(top, rect.top - 5, bounds?.top ?? top);
  const right = Math.min(left + width, rect.right + 5, bounds?.right ?? left + width);
  const bottom = Math.min(top + height, rect.bottom + 5, bounds?.bottom ?? top + height);
  const panelWidth = Math.min(352, maxX - minX);
  panel.style.setProperty('--sg-panel-width', panelWidth + 'px');
  panel.style.setProperty('--sg-panel-max-height', Math.max(100, maxY - minY) + 'px');
  const panelHeight = panel.getBoundingClientRect().height;
  const centerX = clamp((x + right) / 2, minX, maxX);
  const panelLeft = clamp(centerX - panelWidth / 2, minX, maxX - panelWidth);
  const below = maxY - bottom;
  const above = y - minY;
  const up = below >= panelHeight + 16 || below >= above;
  const panelTop = clamp(up ? bottom + 16 : y - panelHeight - 16, minY, maxY - panelHeight);
  const gap = up ? panelTop - bottom : y - (panelTop + panelHeight);
  return {
    hole: right > x && bottom > y ? {left:x, top:y, width:right-x, height:bottom-y} : undefined,
    panel: {left:panelLeft, top:panelTop, width:panelWidth, height:panelHeight},
    arrow: gap > 8 && right > x && bottom > y ? {
      x: clamp(centerX, panelLeft + 15, panelLeft + panelWidth - 15),
      y: up ? panelTop : panelTop + panelHeight,
      up,
    } : undefined,
  };
}

export function Spotlight({title, source, steps, onStart, onSkip, onComplete, onUnavailable}: {
  title: string;
  source?: Element;
  steps?: GuideStep[];
  onStart?: () => void;
  onSkip: () => void;
  onComplete?: () => void;
  onUnavailable?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const safeArea = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [index, setIndex] = useState(0);
  const [position, setPosition] = useState<Position>({});
  const active = steps?.[index];
  const total = steps?.length ?? 0;
  const unavailable = useRef(onUnavailable);

  useEffect(() => { unavailable.current = onUnavailable; }, [onUnavailable]);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  useEffect(() => {
    titleRef.current?.focus({preventScroll: true});
    if (!active || !source || !steps || !panel.current || !safeArea.current) return;
    const box = panel.current;
    const safe = safeArea.current;
    const guideSource = source;
    const guideSteps = steps;
    const step = active;
    const focus = requestAnimationFrame(() => titleRef.current?.focus({preventScroll: true}));
    let frame = 0;
    let lastTarget: HTMLElement | undefined;
    const resize = new ResizeObserver(schedule);
    resize.observe(box);
    const mutations = new MutationObserver(schedule);
    mutations.observe(source, {subtree:true, childList:true, attributes:true, attributeFilter:['open','hidden','data-guide','style','class']});

    function update() {
      const target = findGuideAnchor(guideSource, step.anchor);
      if (!target) {
        const next = guideSteps.findIndex((step, n) => n > index && findGuideAnchor(guideSource, step.anchor));
        if (next >= 0) setIndex(next);
        else unavailable.current?.();
        return;
      }
      if (target !== lastTarget) {
        if (lastTarget) resize.unobserve(lastTarget);
        resize.observe(target);
        const targetRect = target.getBoundingClientRect();
        const viewportHeight = window.visualViewport?.height ?? innerHeight;
        if (targetRect.bottom > viewportHeight * .82 || targetRect.top < viewportHeight * .12) {
          target.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'});
        }
        lastTarget = target;
      }
      const layout = measure(target, box, safe);
      setPosition(previous => JSON.stringify(previous) === JSON.stringify(layout) ? previous : layout);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(focus);
      frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
    };
  }, [active, index, source, steps]);

  function move(direction: 1 | -1) {
    if (!steps || !source) return;
    for (let next = index + direction; next >= 0 && next < steps.length; next += direction) {
      if (findGuideAnchor(source, steps[next].anchor)) {
        setIndex(next);
        return;
      }
    }
    if (direction === 1) onComplete?.();
  }

  const panelStyle = position.panel ? {left:position.panel.left, top:position.panel.top} : undefined;
  const arrowStyle: CSSProperties | undefined = position.arrow ? {left:position.arrow.x, top:position.arrow.y} : undefined;
  return createPortal(<dialog ref={dialog} className="sg-spotlight" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => {event.preventDefault(); onSkip();}}
    onKeyDown={event => {
      if (!active || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }}>
    <div ref={safeArea} className="sg-safe-area" aria-hidden="true"/>
    {active && position.hole ? <div className="sg-hole" style={position.hole} aria-hidden="true"/> : <div className="sg-scrim" aria-hidden="true"/>}
    {active && position.arrow && <span className="sg-arrow" data-up={position.arrow.up} style={arrowStyle} aria-hidden="true"/>}
    <div ref={panel} className={'sg-panel' + (active ? ' sg-panel-step' : '')} style={panelStyle}>
      {!active ? <Compass size={39} strokeWidth={1.2} aria-hidden="true"/> : <span className="sg-counter" aria-live="polite">{index + 1} из {total} · {title}</span>}
      <h2 id={titleId} tabIndex={-1} ref={titleRef}>{active?.title ?? title}</h2>
      <p id={descriptionId}>{active?.description ?? 'Коротко покажем разделы Studio, которые доступны вашему аккаунту.'}</p>
      <div className="sg-controls">
        <Button variant="quiet" onClick={onSkip}>Пропустить</Button>
        {Boolean(active && index) && <Button variant="secondary" onClick={() => move(-1)}>Назад</Button>}
        {active ? <Button onClick={() => move(1)}>{index === total - 1 ? 'Готово' : 'Далее'}</Button> :
          <Button onClick={onStart}>Познакомиться со Studio</Button>}
      </div>
    </div>
  </dialog>, document.body);
}
