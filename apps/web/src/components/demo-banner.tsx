import { DEMO_TODAY } from '@/lib/demo';

const dayLabel = (d: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date(`${d}T12:00:00+07:00`));

/** Small, always-visible note on the public demo: simulated data, pinned date, nightly reset. */
export function DemoBanner() {
  if (!DEMO_TODAY) return null;
  return (
    <div role="note" className="pointer-events-none fixed right-3 bottom-3 z-[60] max-w-[calc(100vw-24px)] rounded-full bg-[#0F141B]/90 px-3.5 py-1.5 text-[12px] font-medium text-white shadow-lg backdrop-blur print:hidden">
      <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#A3D30F] align-middle" aria-hidden="true" />
      Demo publik · data simulasi · tanggal {dayLabel(DEMO_TODAY)} · direset tiap malam
    </div>
  );
}
