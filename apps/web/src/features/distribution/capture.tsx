'use client';

import { PHOTO_MAX_BYTES, SIGNATURE_MAX_BYTES } from '@vantor/contracts';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';

const bytesOf = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

/**
 * Shrink a camera photo in the browser until it fits the server limit (spec m6 Keamanan: ≤ 400 KB):
 * longest side 1280 px, then lower JPEG quality / size step by step.
 */
export async function compressPhoto(file: File, maxBytes = PHOTO_MAX_BYTES): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Pilih berkas gambar');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Gambar tidak bisa dibaca'));
      i.src = url;
    });
    let side = 1280;
    for (let attempt = 0; attempt < 6; attempt++) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const q of [0.8, 0.65, 0.5]) {
        const out = canvas.toDataURL('image/jpeg', q);
        if (bytesOf(out) <= maxBytes) return out;
      }
      side = Math.round(side * 0.75);
    }
    throw new Error('Foto terlalu besar — coba ambil ulang');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Camera / gallery picker that stores a compressed data URL. */
export function PhotoInput({ label, value, onChange }: { label: string; value: string | null; onChange: (dataUrl: string | null) => void }) {
  const id = useId();
  const [err, setErr] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    try {
      onChange(await compressPhoto(file));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal memproses foto');
    }
  };
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-medium">{label}</label>
      <div className="flex items-center gap-3">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local data URL preview
          <img src={value} alt={`Pratinjau ${label}`} className="h-16 w-16 rounded-card object-cover" />
        ) : null}
        <input id={id} type="file" accept="image/*" capture="environment" onChange={(e) => void pick(e.target.files?.[0])} className="min-w-0 flex-1 text-sm file:mr-3 file:h-10 file:rounded-full file:border-0 file:bg-surface-2 file:px-4 file:text-sm" />
        {value ? <Button type="button" variant="ghost" onClick={() => onChange(null)}>Hapus</Button> : null}
      </div>
      {err ? <p role="alert" className="text-xs text-danger">{err}</p> : null}
    </div>
  );
}

/** Finger / mouse signature on a small canvas; exported as PNG (≤ 100 KB). */
export function SignaturePad({ label = 'Tanda tangan penerima', onChange }: { label?: string; onChange: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [signed, setSigned] = useState(false);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    const ctx = ref.current!.getContext('2d')!;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.1, p.y + 0.1);
    ctx.stroke();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const p = point(e);
    const ctx = ref.current!.getContext('2d')!;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const out = ref.current!.toDataURL('image/png');
    setSigned(true);
    onChange(bytesOf(out) <= SIGNATURE_MAX_BYTES ? out : null);
  };
  const clear = () => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    setSigned(false);
    onChange(null);
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium">{label}</span>
        {signed ? <button type="button" onClick={clear} className="text-[13px] text-primary hover:underline">Ulangi</button> : <span className="text-xs text-muted">Gores di kotak ini</span>}
      </div>
      <canvas ref={ref} width={480} height={180} role="img" aria-label={label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} className="h-36 w-full touch-none rounded-card border border-border bg-white" />
    </div>
  );
}

export type Gps = { lat: number; lng: number; accuracy?: number };

/** One GPS fix at confirmation time, only if the browser allows it (denied / timeout → null = "tanpa lokasi"). */
export function readGps(timeoutMs = 8000): Promise<Gps | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), timeoutMs + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(t);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}
