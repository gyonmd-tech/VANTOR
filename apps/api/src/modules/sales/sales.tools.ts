import { Injectable, type OnModuleInit } from '@nestjs/common';
import { P } from '@vantor/contracts';
import { z } from 'zod';
import { AssistantToolRegistry, defineTool, rp } from '../../platform/assistant/tool-registry.js';
import { OrdersService } from './application/orders.service.js';
import { ReceivablesService } from './application/receivables.service.js';
import { SalesScope } from './application/support.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';

/** Asisten AI tools of Sales (ADR-035 §3): receivables per customer + document lookups. */
@Injectable()
export class SalesAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly orders: OrdersService,
    private readonly ar: ReceivablesService,
    private readonly scope: SalesScope,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      defineTool({
        name: 'piutang_pelanggan',
        description: 'Faktur yang belum lunas milik satu pelanggan: sisa tagihan, jatuh tempo, telat berapa hari. Isi `pelanggan` dengan kode atau sebagian nama pelanggan.',
        permission: P.salesOrder.view,
        input: z.object({ pelanggan: z.string().trim().min(2).max(80) }),
        step: 'Membaca piutang pelanggan…',
        run: async (a, i) => {
          // The AR list's `q` matches document numbers only: find the customers by code/name first
          // (the trial found "Rp 0" for a customer with open invoices).
          const customers = await this.scope.partners.searchCustomers(this.prisma, a.companyId, i.pelanggan, 5);
          if (customers.length === 0) {
            return { data: { ditemukan: false, catatan: `Tidak ada pelanggan dengan kode/nama "${i.pelanggan}".` }, source: { label: 'Penjualan › Piutang & penagihan', path: '/sales/receivables', dataAt: new Date().toISOString() } };
          }
          const lists = await Promise.all(customers.map((c) => this.ar.arList(a, { page: 1, pageSize: 20, status: 'OPEN', customerId: c.id })));
          const items = lists.flatMap((l) => l.data).slice(0, 30);
          const count = lists.reduce((s, l) => s + l.meta.total, 0);
          const total = items.reduce((s, x) => s + Number(x.outstanding), 0);
          return {
            data: { pelangganCocok: customers.map((c) => ({ kode: c.code, nama: c.name })), fakturTerbuka: count, totalSisaDiTabel: total, baris: items.map((x) => ({ pelanggan: x.customer.code, nama: x.customer.name, faktur: x.docNo, jatuhTempo: x.dueDate, sisa: Number(x.outstanding), telatHari: x.daysOverdue })) },
            table: { title: `Piutang "${i.pelanggan}" — ${rp(total)}${count > items.length ? ` (${items.length} dari ${count} faktur)` : ''}`, columns: ['Pelanggan', 'Faktur', 'Jatuh tempo', 'Sisa', 'Telat'], rows: items.map((x) => [x.customer.name, x.docNo, x.dueDate, rp(x.outstanding), x.daysOverdue > 0 ? `${x.daysOverdue} hari` : '–']) },
            source: { label: 'Penjualan › Piutang & penagihan', path: '/sales/receivables', dataAt: new Date().toISOString() },
          };
        },
      }),
    );
    this.registry.registerLookup(
      {
        label: 'Sales order',
        permission: P.salesOrder.view,
        find: async (a, docNo) => {
          const r = await this.orders.list(a, { page: 1, pageSize: 5, q: docNo });
          const o = r.data.find((x) => x.docNo.toUpperCase() === docNo.toUpperCase());
          if (!o) return null;
          return {
            data: { jenis: 'Sales order', nomor: o.docNo, status: o.status, pelanggan: o.customer.name, tanggal: o.orderDate, total: Number(o.total), terkirimPersen: o.shippedPct },
            table: { title: o.docNo, columns: ['Status', 'Pelanggan', 'Tanggal', 'Total', 'Terkirim'], rows: [[o.status, o.customer.name, o.orderDate, rp(o.total), `${Math.round(o.shippedPct)}%`]] },
            source: { label: `Penjualan › ${o.docNo}`, path: `/sales/orders/${o.id}`, dataAt: new Date().toISOString() },
          };
        },
      },
      {
        label: 'Faktur',
        permission: P.salesOrder.view,
        find: async (a, docNo) => {
          const r = await this.ar.invoices(a, { page: 1, pageSize: 5, q: docNo });
          const f = r.data.find((x) => x.docNo.toUpperCase() === docNo.toUpperCase());
          if (!f) return null;
          return {
            data: { jenis: 'Faktur', nomor: f.docNo, status: f.status, pelanggan: f.customer.name, tanggal: f.invoiceDate, jatuhTempo: f.dueDate, total: Number(f.total), sisa: Number(f.outstanding) },
            table: { title: f.docNo, columns: ['Status', 'Pelanggan', 'Jatuh tempo', 'Total', 'Sisa'], rows: [[f.status === 'PAID' ? 'Lunas' : 'Terbuka', f.customer.name, f.dueDate, rp(f.total), rp(f.outstanding)]] },
            source: { label: `Penjualan › ${f.docNo}`, path: `/sales/invoices/${f.id}`, dataAt: new Date().toISOString() },
          };
        },
      },
    );
  }
}
