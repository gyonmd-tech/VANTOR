'use client';

/** Short beep after every scan (spec m7c C6): high = added, low double = not recognised. */
let ctx: AudioContext | null = null;
export function beep(ok: boolean): void {
  try {
    ctx = ctx ?? new AudioContext();
    const tone = (freq: number, at: number, dur: number) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.frequency.value = freq;
      o.type = 'square';
      g.gain.value = 0.05;
      o.connect(g).connect(ctx!.destination);
      o.start(ctx!.currentTime + at);
      o.stop(ctx!.currentTime + at + dur);
    };
    if (ok) tone(1800, 0, 0.07);
    else {
      tone(300, 0, 0.12);
      tone(300, 0.18, 0.12);
    }
  } catch {
    /* no audio (autoplay policy, test browser): silent */
  }
}
