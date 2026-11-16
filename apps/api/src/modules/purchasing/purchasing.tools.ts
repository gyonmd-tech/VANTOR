import { Injectable, type OnModuleInit } from '@nestjs/common';
import { P } from '@vantor/contracts';
import { AssistantToolRegistry, rp } from '../../platform/assistant/tool-registry.js';
import { OrdersService } from './application/orders.service.js';
import { ReceiptsService } from './application/receipts.service.js';

/** Asisten AI document lookups of Purchasing (ADR-035 §3): PO and goods receipts by number. */
@Injectable()
export class PurchasingAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly orders: OrdersService,
    private readonly receipts: ReceiptsService,
  ) {}

  onModuleInit(): void {
    this.registry.registerLookup(
      {
        label: 'Purchase order',
        permission: P.purchaseOrder.view,
        find: async (a, docNo) => {
          const r = await this.orders.list(a, { page: 1, pageSize: 5, q: docNo, supplierId: undefined, warehouseId: undefined });
          const o = r.data.find((x) => x.docNo.toUpperCase() === docNo.toUpperCase());
          if (!o) return null;
          return {
            data: { jenis: 'Purchase order', nomor: o.docNo, status: o.status, supplier: o.supplier.name, tanggal: o.orderDate, perkiraanDatang: o.expectedDate, total: Number(o.total), diterimaPersen: o.receivedPct },
            table: { title: o.docNo, columns: ['Status', 'Supplier', 'Tanggal', 'Total', 'Diterima'], rows: [[o.status, o.supplier.name, o.orderDate, rp(o.total), `${Math.round(o.receivedPct)}%`]] },
            source: { label: `Purchasing › ${o.docNo}`, path: `/purchasing/orders/${o.id}`, dataAt: new Date().toISOString() },
          };
        },
      },
      {
        label: 'Penerimaan barang',
        permission: P.purchaseOrder.view,
        find: async (a, docNo) => {
          const r = await this.receipts.list(a, { page: 1, pageSize: 5, q: docNo, supplierId: undefined, warehouseId: undefined });
          const g = r.data.find((x) => x.docNo.toUpperCase() === docNo.toUpperCase());
          if (!g) return null;
          return {
            data: { jenis: 'Penerimaan barang', nomor: g.docNo, po: g.order.docNo, supplier: g.supplier.name, diterima: g.receivedAt, nilai: Number(g.value), baris: g.lineCount },
            table: { title: g.docNo, columns: ['PO', 'Supplier', 'Diterima', 'Nilai'], rows: [[g.order.docNo, g.supplier.name, g.receivedAt.slice(0, 10), rp(g.value)]] },
            source: { label: `Purchasing › ${g.docNo}`, path: `/purchasing/receipts/${g.id}`, dataAt: new Date().toISOString() },
          };
        },
      },
    );
  }
}
