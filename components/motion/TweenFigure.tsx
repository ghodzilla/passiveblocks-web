'use client';

import React, { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { formatFigure, tweenableFigure } from '@/components/motion/figure';

const TWEEN_MS = 360;
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type CountWindow = Window & { __pbT0?: number; __pbCountDone?: number };

function paintShadow(node: HTMLElement, value: string) {
  let holder = node.shadowRoot?.firstElementChild as HTMLElement | null;
  if (!holder) {
    const shadow = node.shadowRoot ?? node.attachShadow({ mode: 'open' });
    holder = document.createElement('span');
    holder.style.cssText = 'display:block;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums';
    shadow.appendChild(holder);
    node.setAttribute('data-pb-ran', '1');
  }
  holder.textContent = value;
}

/**
 * Counts a formatted figure once, from zero to its real value.
 * The inline boot script owns the first run. Later updates replace the
 * text in place. An invisible copy reserves the final width.
 */
export const TweenFigure = memo(function TweenFigure({
  text,
  align = 'start',
  className = '',
}: {
  text: string;
  align?: 'start' | 'end';
  className?: string;
}) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const shownRef = useRef<HTMLSpanElement>(null);
  const tweened = useRef(false);
  const last = useRef<number | null>(null);
  const figure = tweenableFigure(text);

  useIsoLayoutEffect(() => {
    const node = shownRef.current;
    const wrap = wrapRef.current;
    if (!node) return;
    const parsed = tweenableFigure(text);
    if (!parsed) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!tweened.current) {
      tweened.current = true;
      last.current = parsed.value;
      if (reduced) {
        node.setAttribute('data-count-done', '1');
        return;
      }
      const clock = (window as CountWindow).__pbT0;
      if (clock && !node.shadowRoot) {
        const raw = Math.min(1, (performance.now() - clock) / TWEEN_MS);
        const ratio = raw >= 1 ? 1 : 1 - (1 - raw) ** 3;
        paintShadow(node, raw >= 1 ? text : formatFigure(parsed, Math.abs(parsed.value) * ratio));
        if (raw >= 1) node.setAttribute('data-count-done', '1');
      }
      return;
    }

    const previous = last.current;
    last.current = parsed.value;
    node.setAttribute('data-count-done', '1');
    if (!reduced && node.getAttribute('data-pb-ran') === '1') paintShadow(node, text);
    if (wrap && previous != null && previous !== parsed.value) {
      wrap.classList.remove('pb-flash-up', 'pb-flash-down');
      void wrap.offsetWidth;
      wrap.classList.add(parsed.value > previous ? 'pb-flash-up' : 'pb-flash-down');
    }
  }, [text]);

  if (!figure) return <span className={className}>{text}</span>;

  const place = align === 'end' ? 'text-right' : 'text-left';
  return (
    <span
      ref={wrapRef}
      className={`pb-figure relative inline-block whitespace-nowrap align-baseline tabular-nums ${className}`}
      data-figure={text}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden className="invisible">{text}</span>
      <span
        ref={shownRef}
        aria-hidden
        data-count={text}
        suppressHydrationWarning
        className={`pb-count absolute inset-0 whitespace-nowrap tabular-nums ${place}`}
      />
      <span aria-hidden className={`pb-count-fallback absolute inset-0 whitespace-nowrap tabular-nums ${place}`}>
        {text}
      </span>
    </span>
  );
});
