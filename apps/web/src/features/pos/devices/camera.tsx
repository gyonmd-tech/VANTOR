'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { Modal } from '@/components/kit';

type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;

/** The browser's own barcode reader (Chromium on Windows/Android/ChromeOS). */
export const cameraSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

/**
 * Camera as a scanner (spec m7c C6): a webcam or the tablet's back camera reads one barcode and
 * hands it to the register like a scanner would.
 */
export function CameraScan({ open, onClose, onCode }: { open: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [e, setE] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let done = false;
    const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
    const detector = new Ctor({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code'] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(async (s) => {
        stream = s;
        if (!video.current) return;
        video.current.srcObject = s;
        await video.current.play();
        timer = setInterval(async () => {
          if (done || !video.current) return;
          try {
            const hits = await detector.detect(video.current);
            if (hits[0]?.rawValue) {
              done = true;
              onCode(hits[0].rawValue);
            }
          } catch {
            /* frame not ready */
          }
        }, 250);
      })
      .catch(() => setE('Kamera tidak bisa dibuka — izinkan akses kamera di browser'));
    return () => {
      done = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, onCode]);
  return (
    <Modal open={open} onClose={onClose} title="Scan dengan kamera">
      <div className="space-y-3">
        {e ? <Alert>{e}</Alert> : null}
        <div className="relative overflow-hidden rounded-2xl bg-black">
          <video ref={video} muted playsInline className="aspect-video w-full object-cover" />
          <div aria-hidden className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-accent" />
        </div>
        <p className="text-sm text-muted">Arahkan barcode ke garis hijau. Barang langsung masuk keranjang.</p>
        <Button variant="secondary" className="w-full" onClick={onClose}>
          Tutup
        </Button>
      </div>
    </Modal>
  );
}
