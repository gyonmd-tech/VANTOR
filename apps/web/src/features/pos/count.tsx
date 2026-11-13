'use client';

import { DENOMINATIONS, type DenominationCount } from '@vantor/contracts';
import { formatRupiah } from '@/lib/format';

export const countTotal = (c: DenominationCount) => Object.entries(c).reduce((s, [d, n]) => s + Number(d) * (Number(n) || 0), 0);

/** Drawer count per note/coin (POS-R05): pieces × denomination, total live. */
export function DenominationCounter({ value, onChange, idPrefix }: { value: DenominationCount; onChange: (v: DenominationCount) => void; idPrefix: string }) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {DENOMINATIONS.map((d) => {
          const id = `${idPrefix}-${d}`;
          return (
            <label key={d} htmlFor={id} className="flex flex-col gap-1 rounded-card bg-surface-2 p-2">
              <span className="text-xs text-muted">{d >= 1000 ? `${d / 1000} rb` : `${d}`}</span>
              <input
                id={id}
                aria-label={`Jumlah pecahan ${formatRupiah(String(d))}`}
                inputMode="numeric"
                className="h-10 w-full rounded-field border border-border bg-surface px-2 text-right tabular outline-none focus:border-foreground"
                value={value[String(d)] ? String(value[String(d)]) : ''}
                onChange={(e) => {
                  const n = Number(e.target.value.replace(/\D/g, '')) || 0;
                  const next = { ...value };
                  if (n > 0) next[String(d)] = n;
                  else delete next[String(d)];
                  onChange(next);
                }}
              />
            </label>
          );
        })}
      </div>
      <p className="flex justify-between rounded-card bg-primary px-3 py-2 text-primary-foreground">
        <span className="text-sm">Total dihitung</span>
        <span className="tabular text-lg font-medium" data-testid="count-total">
          {formatRupiah(String(countTotal(value)))}
        </span>
      </p>
    </div>
  );
}
