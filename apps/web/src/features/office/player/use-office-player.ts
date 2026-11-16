'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { initialSceneState, officeEventSchema, reduceOffice, sceneAt, type OfficeEvent, type OfficeReplayDaysDto, type OfficeReplayDto, type OfficeSceneState } from '@vantor/contracts';
import { api } from '@/lib/api';

export type PlayerMode = 'replay' | 'live';
export const SPEEDS = [60, 300, 900, 3600] as const;
export type Speed = (typeof SPEEDS)[number];

/** Scene day from 07:00 to 22:00 WIB. */
const dayStart = (date: string) => Date.parse(`${date}T07:00:00+07:00`);
const dayEnd = (date: string) => Date.parse(`${date}T22:00:00+07:00`);
/** HUD refresh (the 3D scene reads `stateRef` every frame instead). */
const UI_MS = 100;
const EPOCH = '1970-01-01T00:00:00.000Z';

export function useReplayDays(enabled: boolean) {
  return useQuery({ queryKey: ['office', 'days'], queryFn: () => api<OfficeReplayDaysDto>('/office/replay/days'), enabled, staleTime: 5 * 60_000 });
}

export type OfficePlayer = {
  state: OfficeSceneState;
  stateRef: RefObject<OfficeSceneState>;
  /** Scene clock (ms since epoch). */
  time: number;
  events: OfficeEvent[];
  loading: boolean;
  error: boolean;
  connected: boolean;
  /** Replay only: jump to a scene time (ms). */
  seek: (ms: number) => void;
  /** Replay only: the next event after the current time. */
  nextEventAt: number | null;
  range: [number, number] | null;
  refreshedAt: string | null;
  storeCode: string | null;
};

/**
 * One player for both modes (OF-R04): Replay folds the day's events up to a scene clock that runs
 * `speed`× real time; Live applies each event of `/events/stream` as it arrives on the wall clock.
 */
export function useOfficePlayer(o: {
  mode: PlayerMode;
  date: string | null;
  storeId: string | null;
  speed: Speed;
  playing: boolean;
  /** Events just applied (the narrator listens); `reset` after a seek or a new day. */
  onApplied?: (events: OfficeEvent[], reset: boolean) => void;
}): OfficePlayer {
  const applied = useRef(o.onApplied);
  useEffect(() => {
    applied.current = o.onApplied;
  });
  const replay = useQuery({
    queryKey: ['office', 'replay', o.date, o.storeId],
    queryFn: () => api<OfficeReplayDto>('/office/replay', { query: { date: o.date!, ...(o.storeId ? { storeId: o.storeId } : {}) } }),
    enabled: o.mode === 'replay' && !!o.date,
    staleTime: 5 * 60_000,
  });
  const events = useMemo(() => (o.mode === 'replay' ? (replay.data?.events ?? []) : []), [o.mode, replay.data]);
  const range = useMemo<[number, number] | null>(() => (o.mode === 'replay' && o.date ? [dayStart(o.date), dayEnd(o.date)] : null), [o.mode, o.date]);

  const timeRef = useRef<number>(0);
  const stateRef = useRef<OfficeSceneState>(initialSceneState(EPOCH));
  const [ui, setUi] = useState<{ state: OfficeSceneState; time: number }>(() => ({ state: initialSceneState(EPOCH), time: 0 }));
  const [connected, setConnected] = useState(false);
  const cursor = useRef(0);

  // Replay: reset to 07:00 whenever the day (or its events) change.
  useEffect(() => {
    if (!range) return;
    timeRef.current = range[0];
    cursor.current = 0;
    stateRef.current = initialSceneState(new Date(range[0]).toISOString());
    applied.current?.([], true);
  }, [range, events]);

  // Replay clock: advance, apply due events incrementally, publish to the HUD at ~10 Hz.
  useEffect(() => {
    if (o.mode !== 'replay' || !range) return;
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (o.playing) timeRef.current = Math.min(range[1], timeRef.current + dt * o.speed);
      const iso = new Date(timeRef.current).toISOString();
      let s = stateRef.current;
      const fresh: OfficeEvent[] = [];
      while (cursor.current < events.length && events[cursor.current]!.at <= iso) {
        const e = events[cursor.current++]!;
        fresh.push(e);
        s = reduceOffice(s, e);
      }
      stateRef.current = { ...s, at: iso };
      if (fresh.length) applied.current?.(fresh, false);
      if (now - lastUi > UI_MS) {
        lastUi = now;
        setUi({ state: stateRef.current, time: timeRef.current });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [o.mode, o.playing, o.speed, range, events]);

  // Live: the event stream on the wall clock (the browser reconnects with Last-Event-ID itself).
  useEffect(() => {
    if (o.mode !== 'live') return;
    stateRef.current = initialSceneState(new Date().toISOString());
    const es = new EventSource('/api/v1/events/stream', { withCredentials: true });
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener('office', (m) => {
      const parsed = officeEventSchema.safeParse(JSON.parse((m as MessageEvent<string>).data));
      if (parsed.success) {
        stateRef.current = reduceOffice(stateRef.current, parsed.data);
        applied.current?.([parsed.data], false);
      }
    });
    const t = setInterval(() => {
      timeRef.current = Date.now();
      stateRef.current = { ...stateRef.current, at: new Date().toISOString() };
      setUi({ state: stateRef.current, time: timeRef.current });
    }, UI_MS * 5);
    return () => {
      clearInterval(t);
      es.close();
      setConnected(false);
    };
  }, [o.mode]);

  const seek = (ms: number) => {
    if (!range) return;
    timeRef.current = Math.max(range[0], Math.min(range[1], ms));
    const iso = new Date(timeRef.current).toISOString();
    stateRef.current = sceneAt(events, new Date(range[0]).toISOString(), iso);
    cursor.current = events.findIndex((e) => e.at > iso);
    if (cursor.current < 0) cursor.current = events.length;
    applied.current?.([], true);
    setUi({ state: stateRef.current, time: timeRef.current });
  };
  const nextEventAt = useMemo(() => {
    const iso = new Date(ui.time).toISOString();
    const e = events.find((x) => x.at > iso && x.kind !== 'KPI_SNAPSHOT' && x.kind !== 'STORE_SALES_HOUR');
    return e ? Date.parse(e.at) : null;
  }, [events, ui.time]);

  return {
    state: ui.state,
    stateRef,
    time: ui.time,
    events,
    loading: o.mode === 'replay' && replay.isLoading,
    error: o.mode === 'replay' && replay.isError,
    connected,
    seek,
    nextEventAt,
    range,
    refreshedAt: replay.data?.refreshedAt ?? null,
    storeCode: replay.data?.storeCode ?? null,
  };
}
