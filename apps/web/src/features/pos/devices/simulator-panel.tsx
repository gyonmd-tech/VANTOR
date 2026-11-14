'use client';

import type { DeviceProfile } from '@vantor/contracts';
import { useState } from 'react';
import { formatRupiah } from '@/lib/format';
import { ReceiptView } from '../receipt';
import { simulator, useSimulator } from './simulator';

/**
 * Floating panel for the simulated devices of this terminal (ADR-027 §3): the last receipt the
 * "printer" printed and the drawer state, the weight on the scale, and the EDC waiting for a card.
 */
export function SimulatorPanel({ profile }: { profile: DeviceProfile }) {
  const sim = useSimulator();
  const [open, setOpen] = useState(false);
  const printer = profile.printer.kind === 'SIMULATOR';
  const scale = profile.scale.kind === 'SIMULATOR';
  const edc = profile.edc.kind === 'SIMULATOR';
  if (!printer && !scale && !edc) return null;
  const drawerOpen = sim.drawerOpenAt !== null;
  return (
    <aside aria-label="Simulator perangkat" className="fixed bottom-3 left-3 z-40 w-[320px] rounded-[18px] border border-border bg-surface shadow-lg print:hidden">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-sm font-medium">
        <span>Simulator perangkat</span>
        <span className="flex items-center gap-2">
          {printer && drawerOpen ? (
            <span data-testid="sim-drawer" className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">
              Laci terbuka
            </span>
          ) : null}
          {edc && sim.edc ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning">EDC menunggu</span> : null}
          <span aria-hidden>{open ? '▾' : '▴'}</span>
        </span>
      </button>
      {open || sim.edc ? (
        <div className="max-h-[60vh] space-y-3 overflow-auto border-t border-border p-3 text-sm">
          {edc && sim.edc ? (
            <section className="space-y-2 rounded-xl bg-warning-soft p-3">
              <p className="font-medium text-warning">
                EDC: {sim.edc.method} {formatRupiah(sim.edc.amount)} — tempel/gesek kartu
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="h-9 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground" onClick={() => simulator.answer({ status: 'APPROVED', reference: `APR${Math.floor(Math.random() * 1e6).toString().padStart(6, '0')}`, card: String(1000 + Math.floor(Math.random() * 9000)) })}>
                  Setujui
                </button>
                <button type="button" className="h-9 rounded-full border border-border bg-surface px-3 text-xs font-medium" onClick={() => simulator.answer({ status: 'DECLINED', message: 'Ditolak bank (saldo tidak cukup)' })}>
                  Tolak
                </button>
                <button type="button" className="h-9 rounded-full border border-border bg-surface px-3 text-xs font-medium" onClick={() => simulator.answer({ status: 'TIMEOUT', message: 'EDC tidak menjawab' })}>
                  Waktu habis
                </button>
              </div>
            </section>
          ) : null}
          {scale ? (
            <section className="space-y-1.5">
              <p className="text-xs text-muted">Timbangan (kg)</p>
              <div className="flex items-center gap-2">
                <input aria-label="Berat simulator" inputMode="decimal" className="h-9 w-28 rounded-field border border-border px-2 tabular" value={sim.weight} onChange={(e) => simulator.setWeight(e.target.value.replace(',', '.'), sim.stable)} />
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={sim.stable} onChange={(e) => simulator.setWeight(sim.weight, e.target.checked)} /> stabil
                </label>
              </div>
            </section>
          ) : null}
          {printer ? (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Printer · {sim.printed.length} struk</span>
                {drawerOpen ? (
                  <button type="button" className="underline" onClick={() => simulator.closeDrawer()}>
                    tutup laci
                  </button>
                ) : (
                  <span>laci tertutup · dibuka {sim.drawerOpens}×</span>
                )}
              </div>
              {sim.printed[0] ? (
                <div data-testid="sim-receipt" className="max-h-72 overflow-auto rounded-lg border border-border">
                  <ReceiptView doc={sim.printed[0]} />
                </div>
              ) : (
                <p className="text-xs text-muted">Belum ada yang dicetak.</p>
              )}
            </section>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}
