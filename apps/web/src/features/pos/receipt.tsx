'use client';

import type { PosReturnDto, SaleDto } from '@vantor/contracts';
import { returnReceipt, saleReceipt, type ReceiptDoc } from '@vantor/pos-core';
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/**
 * Thermal receipt (58/80 mm) for the browser print dialog and the screen, rendered from the same
 * ReceiptDoc the ESC/POS printer gets (ADR-029 §2). Only this element is visible when printing.
 */
export function Receipt({ sale, ret, doc }: { sale?: SaleDto | null; ret?: PosReturnDto | null; doc?: ReceiptDoc | null }) {
  const d = doc ?? (ret ? returnReceipt(ret) : sale ? saleReceipt(sale) : null);
  if (!d) return null;
  return <ReceiptView doc={d} />;
}

export function ReceiptView({ doc }: { doc: ReceiptDoc }) {
  return (
    <div id="pos-receipt" className="mx-auto bg-white p-2 font-mono text-[11px] leading-snug text-black" style={{ width: `${doc.width}mm` }}>
      {doc.blocks.map((b, i) => {
        switch (b.t) {
          case 'text':
            return (
              <p key={i} className={`${b.align === 'center' ? 'text-center' : b.align === 'right' ? 'text-right' : ''} ${b.bold ? 'font-bold' : ''} ${b.big ? 'text-[13px]' : ''}`}>
                {b.text}
              </p>
            );
          case 'row':
            return (
              <div key={i} className={`flex justify-between gap-2 ${b.bold ? 'font-bold' : ''}`}>
                <span>{b.left}</span>
                <span className="tabular whitespace-nowrap">{b.right}</span>
              </div>
            );
          case 'rule':
            return <hr key={i} className={`my-1 border-black ${b.char === '=' ? 'border-double border-t-2' : 'border-dashed'}`} />;
          case 'qr':
            return <Qr key={i} data={b.data} />;
          case 'feed':
            return <div key={i} style={{ height: `${b.lines * 0.6}em` }} />;
        }
      })}
    </div>
  );
}

function Qr({ data }: { data: string }) {
  const src = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(data);
    q.make();
    return q.createDataURL(3, 0);
  }, [data]);
  // eslint-disable-next-line @next/next/no-img-element -- a generated data URL, not a remote image
  return <img src={src} alt={`QR ${data}`} className="mx-auto my-1 h-20 w-20 [image-rendering:pixelated]" />;
}
