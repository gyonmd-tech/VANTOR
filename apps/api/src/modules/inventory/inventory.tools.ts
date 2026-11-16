import { Injectable, type OnModuleInit } from '@nestjs/common';
import { P } from '@vantor/contracts';
import { z } from 'zod';
import { AssistantToolRegistry, defineTool } from '../../platform/assistant/tool-registry.js';
import { StockQueriesService } from './application/stock-queries.service.js';

const num = (v: string) => Number(v).toLocaleString('id-ID');

/** Asisten AI tools of Inventory (ADR-035 §3): run as the asker — its warehouses only. */
@Injectable()
export class InventoryAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly queries: StockQueriesService,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      defineTool({
        name: 'cari_stok',
        description: 'Stok tersedia sebuah barang per gudang/toko. Isi `barang` dengan kode atau sebagian nama barang.',
        permission: P.stock.view,
        input: z.object({ barang: z.string().trim().min(2).max(80).describe('Kode atau nama barang') }),
        step: 'Mencari stok barang…',
        run: async (a, i) => {
          const r = await this.queries.stock(a, { page: 1, pageSize: 15, q: i.barang, groupBy: 'product', warehouseId: undefined, locationId: undefined, includeZero: false });
          return {
            data: { ditemukan: r.meta.total, baris: r.data.map((s) => ({ kode: s.product.code, nama: s.product.name, gudang: s.warehouse.code, qty: Number(s.qtyOnHand), satuan: s.product.baseUom })) },
            table: { title: `Stok "${i.barang}"`, columns: ['Barang', 'Gudang', 'Qty'], rows: r.data.map((s) => [`${s.product.code} ${s.product.name}`, s.warehouse.code, `${num(s.qtyOnHand)} ${s.product.baseUom}`]) },
            source: { label: 'Gudang › Stok', path: `/inventory?q=${encodeURIComponent(i.barang)}`, dataAt: new Date().toISOString() },
          };
        },
      }),
      defineTool({
        name: 'stok_kritis',
        description: 'Barang yang stoknya di bawah minimum (perlu dipesan ulang), dengan jumlah saran pesan.',
        permission: P.stock.view,
        input: z.object({}),
        step: 'Memeriksa stok di bawah minimum…',
        run: async (a) => {
          const r = await this.queries.reorder(a, { onlyNeeded: true });
          const top = r.slice(0, 15);
          return {
            data: { jumlah: r.length, baris: top.map((x) => ({ kode: x.product.code, nama: x.product.name, gudang: x.warehouse.code, stok: Number(x.onHand), min: Number(x.minQty), saranPesan: Number(x.suggestedQty) })) },
            table: { title: `Di bawah minimum (${r.length})`, columns: ['Barang', 'Gudang', 'Stok', 'Min', 'Saran pesan'], rows: top.map((x) => [`${x.product.code} ${x.product.name}`, x.warehouse.code, num(x.onHand), num(x.minQty), num(x.suggestedQty)]) },
            source: { label: 'Gudang › Titik pesan ulang', path: '/inventory/reorder', dataAt: new Date().toISOString() },
          };
        },
      }),
    );
  }
}
