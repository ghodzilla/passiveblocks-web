'use client';

import React, { useEffect, useRef, type ReactNode } from 'react';

const MS = 230;

/**
 * Native details/summary with a short height transition.
 * The content stays fully opaque. Reduced motion toggles immediately.
 */
export function AnimatedDetails({
  summary,
  children,
  className = '',
  summaryClassName = '',
  bodyClassName = '',
}: {
  summary: ReactNode;
  children: ReactNode;
  className?: string;
  summaryClassName?: string;
  bodyClassName?: string;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const details = detailsRef.current;
    const summaryEl = details?.querySelector('summary');
    const body = details?.querySelector<HTMLElement>(':scope > .pb-details-body');
    if (!details || !summaryEl || !body) return;

    let targetOpen = details.open;
    let timer = 0;

    const clearStyles = () => {
      body.style.height = '';
      body.style.overflow = '';
      body.style.transition = '';
    };

    const finish = () => {
      window.clearTimeout(timer);
      body.removeEventListener('transitionend', onTransition);
      if (!targetOpen) details.open = false;
      clearStyles();
    };

    const onTransition = (event: TransitionEvent) => {
      if (event.target !== body || event.propertyName !== 'height') return;
      finish();
    };

    const animate = (open: boolean) => {
      window.clearTimeout(timer);
      body.removeEventListener('transitionend', onTransition);
      if (open) {
        const wasOpen = details.open;
        details.open = true;
        const full = body.scrollHeight;
        const current = wasOpen ? body.getBoundingClientRect().height : 0;
        body.style.overflow = 'hidden';
        body.style.transition = 'none';
        body.style.height = `${current}px`;
        void body.offsetHeight;
        body.style.transition = `height ${MS}ms cubic-bezier(0.2, 0, 0, 1)`;
        body.style.height = `${full}px`;
      } else {
        const current = body.getBoundingClientRect().height;
        body.style.overflow = 'hidden';
        body.style.transition = 'none';
        body.style.height = `${current}px`;
        void body.offsetHeight;
        body.style.transition = `height ${MS}ms cubic-bezier(0.2, 0, 0, 1)`;
        body.style.height = '0px';
      }
      body.addEventListener('transitionend', onTransition);
      timer = window.setTimeout(finish, MS + 80);
    };

    const onClick = (event: Event) => {
      event.preventDefault();
      targetOpen = !targetOpen;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        window.clearTimeout(timer);
        body.removeEventListener('transitionend', onTransition);
        clearStyles();
        details.open = targetOpen;
        return;
      }
      animate(targetOpen);
    };

    summaryEl.addEventListener('click', onClick);
    return () => {
      summaryEl.removeEventListener('click', onClick);
      body.removeEventListener('transitionend', onTransition);
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <details ref={detailsRef} className={`pb-details group ${className}`}>
      <summary className={summaryClassName}>{summary}</summary>
      <div className={`pb-details-body ${bodyClassName}`}>{children}</div>
    </details>
  );
}
