'use client';

import type { DisplayPairDto } from '@vantor/contracts';
import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { Modal } from '@/components/kit';
import { posApi, type PosDevice } from '../api';

/**
 * Pair a separate customer display (spec m7c C5): a one-time code (10 minutes) shown as a QR of the
 * display URL; the tablet opens it and claims a read-only display token (POS-R29).
 */
export function DisplayPairDialog({ open, device, onClose }: { open: boolean; device: PosDevice; onClose: () => void }) {
  const [pair, setPair] = useState<DisplayPairDto | null>(null);
  const [e, setE] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    posApi<DisplayPairDto>(device, '/pos/display/pair', { method: 'POST' }).then(
      (p) => alive && setPair(p),
      () => alive && setE('Kode layar tidak bisa dibuat — perlu internet'),
    );
    return () => {
      alive = false;
    };
  }, [open, device]);
  const url = pair ? `${window.location.origin}/pos/display?pair=${pair.code}` : '';
  const src = useMemo(() => {
    if (!url) return null;
    const q = qrcode(0, 'M');
    q.addData(url);
    q.make();
    return q.createDataURL(6, 2);
  }, [url]);
  return (
    <Modal
      open={open}
      onClose={() => {
        setPair(null);
        setE(null);
        onClose();
      }}
      title="Pasang layar pelanggan"
    >
      <div className="space-y-3 text-center">
        {e ? <Alert>{e}</Alert> : null}
        {src ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- generated QR data URL */}
            <img src={src} alt="QR pemasangan layar pelanggan" className="mx-auto h-56 w-56 [image-rendering:pixelated]" />
            <p className="text-sm text-muted">Pindai dengan tablet/HP di meja kasir, atau buka alamat ini di perangkat itu:</p>
            <p className="font-mono text-sm break-all">{url}</p>
            <p className="text-2xl font-semibold tracking-[0.3em]" data-testid="display-code">
              {pair!.code}
            </p>
            <p className="text-xs text-muted">Berlaku 10 menit. Layar terpasang tetap jalan sampai terminal dicabut.</p>
          </>
        ) : !e ? (
          <p className="text-sm text-muted">Membuat kode…</p>
        ) : null}
        <Button variant="secondary" className="w-full" onClick={onClose}>
          Selesai
        </Button>
      </div>
    </Modal>
  );
}
