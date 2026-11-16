'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';

const KEY = 'vantor.office.immersive';
const EVENT = 'vantor:immersive';

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return memory;
  }
}
let memory = false;
function write(on: boolean) {
  memory = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* storage blocked: lasts for this page only */
  }
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

/**
 * Kantor 3D full screen (v0.10.2 U9): hides the app sidebar and header (`<html data-immersive>`)
 * and asks the browser for full screen; when the browser refuses (policy, iframe) it stays a
 * focus mode inside the window. F toggles, Esc leaves; the choice is remembered on this device
 * (a reload restores focus mode — browsers only grant full screen after a click).
 */
export function useImmersive() {
  const on = useSyncExternalStore(subscribe, read, () => false);

  useEffect(() => {
    const root = document.documentElement;
    if (on) root.dataset.immersive = '1';
    else delete root.dataset.immersive;
    return () => {
      delete root.dataset.immersive;
    };
  }, [on]);

  const enter = useCallback(() => {
    write(true);
    document.documentElement.requestFullscreen?.().catch(() => {
      /* refused: focus mode in the window */
    });
  }, []);
  const leave = useCallback(() => {
    write(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, []);

  useEffect(() => {
    // Leaving browser full screen (Esc handled by the browser) also leaves the mode.
    let wasFull = !!document.fullscreenElement;
    const onFs = () => {
      if (wasFull && !document.fullscreenElement) write(false);
      wasFull = !!document.fullscreenElement;
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if ((t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return; // a panel or card has the keyboard
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (read()) leave();
        else enter();
      } else if (e.key === 'Escape' && read() && !document.fullscreenElement) leave();
    };
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('keydown', onKey);
    };
  }, [enter, leave]);

  return { on, enter, leave };
}
