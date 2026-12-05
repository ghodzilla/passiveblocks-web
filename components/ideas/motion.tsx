'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import styles from './ideas.module.css';

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function Unfold({
  open,
  onExited,
  children,
}: {
  open: boolean;
  onExited: () => void;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  useLayoutEffect(() => {
    if (!open && !mounted) return;
    if (open) {
      setMounted(true);
      if (prefersReducedMotion()) {
        setShown(true);
        return;
      }
      setShown(false);
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    setShown(false);
    if (prefersReducedMotion()) {
      setMounted(false);
      onExitedRef.current();
      return;
    }
    const timer = window.setTimeout(() => {
      setMounted(false);
      onExitedRef.current();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [mounted, open]);

  if (!mounted) return null;
  return (
    <div className={shown ? styles.unfoldOpen : styles.unfold}>
      <div className={styles.unfoldInner}>{children}</div>
    </div>
  );
}
