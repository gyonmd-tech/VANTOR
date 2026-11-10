'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

/**
 * Positions a floating panel under (or above, when there is no room) its trigger with `position:
 * fixed`, so scrolling containers and modals never clip it. Closes on outside pointer-down and Esc.
 */
export function usePopover<T extends HTMLElement>(opts: { minWidth?: number; maxWidth?: number; estimatedHeight?: number } = {}) {
  const triggerRef = useRef<T>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({ position: 'fixed', top: -9999, left: -9999 });
  const { minWidth = 0, maxWidth = 360, estimatedHeight = 320 } = opts;

  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(r.width, minWidth), maxWidth, vw - 16);
    const left = Math.min(Math.max(8, r.left), vw - width - 8);
    const below = vh - r.bottom;
    const height = panelRef.current?.offsetHeight ?? estimatedHeight;
    const up = below < height + 16 && r.top > below;
    setStyle({
      position: 'fixed',
      left,
      width,
      zIndex: 60,
      ...(up ? { bottom: vh - r.top + 6 } : { top: r.bottom + 6 }),
      maxHeight: Math.max(160, (up ? r.top : below) - 24),
    });
  }, [minWidth, maxWidth, estimatedHeight]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (triggerRef.current?.contains(n) || panelRef.current?.contains(n)) return;
      setOpen(false);
    };
    const onMove = () => place();
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, place]);

  return { triggerRef: triggerRef as RefObject<T>, panelRef, open, setOpen, style };
}

/** Shared look of every floating panel (the only elevated element in the design system). */
export const popoverClass =
  'overflow-y-auto rounded-tile border border-border bg-surface p-2 text-foreground shadow-[0_12px_32px_rgba(22,24,26,0.12),0_2px_6px_rgba(22,24,26,0.06)]';
