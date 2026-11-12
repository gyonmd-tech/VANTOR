import { Injectable, OnModuleInit } from '@nestjs/common';
import { addressInputSchema, partnerInputSchema, type ImportColumnDto, type PartnerDto } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { CellErrors, parseBool, parseDecimal, parseInt } from '../../../../platform/datahub/cells.js';
import { DataHubRegistry, markDuplicates, type DataImporter, type PlannedRow, type RawRow } from '../../../../platform/datahub/importer.js';
import { PricingFacade } from '../../pricing/public/pricing.facade.js';
import { UsersFacade } from '../../users/public/users.facade.js';
import { PartnersService, partnerInclude, toDto } from './partners.service.js';

const zodErrors = (issues: { path: PropertyKey[]; message: string }[]) => issues.map((i) => `${i.path.join('.') || 'baris'}: ${i.message}`);

/** Fields compared to decide UPDATE vs UNCHANGED. */
function comparable(p: PartnerDto, salesman: string | null) {
  return {
    salesman,
    nama: p.name,
    pelanggan: p.isCustomer,
    supplier: p.isSupplier,
    telepon: p.phone,
    email: p.email,
    npwp: p.npwp,
    catatan: p.notes,
    aktif: p.isActive,
    kelas_pelanggan: p.customer?.customerClass ?? null,
    daftar_harga: p.customer?.priceList?.code ?? null,
    limit_kredit: p.customer ? Number(p.customer.creditLimit) : null,
    termin_pelanggan_hari: p.customer?.paymentTermDays ?? null,
    termin_supplier_hari: p.supplier?.paymentTermDays ?? null,
    lead_time_hari: p.supplier?.leadTimeDays ?? null,
    toleransi_lebih_kirim: p.supplier ? Number(p.supplier.overReceiptPct) : null,
  };
}

function diff(a: Record<string, unknown>, b: Record<string, unknown>) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(b)) if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) out[k] = { from: a[k] ?? null, to: b[k] ?? null };
  return out;
}

@Injectable()
export class PartnersImporter implements DataImporter, OnModuleInit {
  readonly entity = 'partners' as const;
  readonly label = 'Mitra (pelanggan & supplier)';
  readonly columns: ImportColumnDto[] = [
    { key: 'kode', header: 'kode', required: true, example: 'PLG-0001' },
    { key: 'nama', header: 'nama', required: true, example: 'Warung Bu Sri' },
    { key: 'pelanggan', header: 'pelanggan', required: false, example: 'ya', note: 'ya/tidak' },
    { key: 'supplier', header: 'supplier', required: false, example: 'tidak', note: 'ya/tidak' },
    { key: 'telepon', header: 'telepon', required: false, example: '081234567890' },
    { key: 'email', header: 'email', required: false, example: '' },
    { key: 'npwp', header: 'npwp', required: false, example: '', note: '15–16 digit' },
    { key: 'kelas_pelanggan', header: 'kelas_pelanggan', required: false, example: 'WARUNG', note: 'RETAIL, WARUNG, MINIMARKET, AGEN' },
    { key: 'daftar_harga', header: 'daftar_harga', required: false, example: 'GROSIR-1' },
    { key: 'limit_kredit', header: 'limit_kredit', required: false, example: '5000000' },
    { key: 'termin_pelanggan_hari', header: 'termin_pelanggan_hari', required: false, example: '14' },
    { key: 'termin_supplier_hari', header: 'termin_supplier_hari', required: false, example: '' },
    { key: 'lead_time_hari', header: 'lead_time_hari', required: false, example: '' },
    { key: 'toleransi_lebih_kirim', header: 'toleransi_lebih_kirim', required: false, example: '', note: 'Supplier: % lebih-kirim yang diterima (0–10), kosong = 0' },
    { key: 'salesman', header: 'salesman', required: false, example: 'salesman.1', note: 'Pelanggan: username salesman, kosong = tanpa salesman' },
    { key: 'catatan', header: 'catatan', required: false, example: '' },
    { key: 'aktif', header: 'aktif', required: false, example: 'ya', note: 'kosong = ya' },
  ];

  constructor(
    private readonly registry: DataHubRegistry,
    private readonly prisma: PrismaService,
    private readonly partners: PartnersService,
    private readonly pricing: PricingFacade,
    private readonly users: UsersFacade,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private async parse(tx: Tx, actor: Actor, rows: RawRow[]) {
    const lists = await this.pricing.listsByCode(tx, actor.companyId);
    const codes = rows.map((r) => (r.values.kode ?? '').trim().toUpperCase()).filter(Boolean);
    const existing = await tx.partner.findMany({ where: { companyId: actor.companyId, code: { in: codes } }, include: partnerInclude });
    const byCode = new Map(existing.map((p) => [p.code, toDto(p)]));
    const userIds = await this.users.idsByUsername(tx, actor.companyId, rows.map((r) => (r.values.salesman ?? '').trim()));
    const usernames = await this.users.usernames(tx, actor.companyId, existing.map((p) => p.customer?.salesmanId ?? ''));
    return rows.map((r) => {
      const v = r.values;
      const c = new CellErrors();
      const isCustomer = c.take(parseBool(v.pelanggan, 'pelanggan', !v.supplier)) ?? false;
      const isSupplier = c.take(parseBool(v.supplier, 'supplier')) ?? false;
      const listCode = (v.daftar_harga ?? '').trim().toUpperCase();
      const list = listCode ? lists.get(listCode) : undefined;
      if (listCode && !list) c.errors.push(`daftar_harga "${listCode}" tidak dikenal`);
      const salesmanName = (v.salesman ?? '').trim().toLowerCase();
      const salesmanId = salesmanName ? userIds.get(salesmanName) : null;
      if (salesmanName && !salesmanId) c.errors.push(`salesman "${salesmanName}" tidak dikenal`);
      const input = {
        code: v.kode ?? '',
        name: v.nama ?? '',
        isCustomer,
        isSupplier,
        phone: v.telepon,
        email: v.email,
        npwp: (v.npwp ?? '').replace(/\D/g, ''),
        notes: v.catatan,
        isActive: c.take(parseBool(v.aktif, 'aktif', true)) ?? true,
        customer: isCustomer
          ? {
              customerClass: (v.kelas_pelanggan || 'WARUNG').toUpperCase(),
              priceListId: list?.id ?? null,
              creditLimit: c.take(parseDecimal(v.limit_kredit, 'limit_kredit', 2, { min: 0 })) ?? '0',
              paymentTermDays: c.take(parseInt(v.termin_pelanggan_hari, 'termin_pelanggan_hari', { max: 180, fallback: 0 })) ?? 0,
              salesmanId: salesmanId ?? null,
            }
          : null,
        supplier: isSupplier
          ? {
              paymentTermDays: c.take(parseInt(v.termin_supplier_hari, 'termin_supplier_hari', { max: 180, fallback: 30 })) ?? 30,
              leadTimeDays: c.take(parseInt(v.lead_time_hari, 'lead_time_hari', { max: 90, fallback: 3 })) ?? 3,
              overReceiptPct: c.take(parseDecimal(v.toleransi_lebih_kirim, 'toleransi_lebih_kirim', 2, { min: 0 })) ?? '0',
            }
          : null,
      };
      const parsed = partnerInputSchema.safeParse(input);
      if (!parsed.success) c.errors.push(...zodErrors(parsed.error.issues));
      const key = (v.kode ?? '').trim().toUpperCase();
      const cur = byCode.get(key) ?? null;
      return { row: r, dto: parsed.success && c.errors.length === 0 ? parsed.data : null, errors: c.errors, key, current: cur, listCode: list?.code ?? null, salesmanName: salesmanName || null, currentSalesman: cur?.customer?.salesman ? (usernames.get(cur.customer.salesman.id) ?? null) : null };
    });
  }

  async plan(tx: Tx, actor: Actor, rows: RawRow[]): Promise<PlannedRow[]> {
    const parsed = await this.parse(tx, actor, rows);
    return markDuplicates(
      parsed.map(({ row, dto, errors, key, current, listCode, salesmanName, currentSalesman }): PlannedRow => {
        if (!dto) return { rowNo: row.rowNo, key, action: 'ERROR', errors };
        if (!current) return { rowNo: row.rowNo, key, action: 'CREATE', errors: [] };
        const next = comparable({
          ...current,
          name: dto.name,
          isCustomer: dto.isCustomer,
          isSupplier: dto.isSupplier,
          phone: dto.phone,
          email: dto.email,
          npwp: dto.npwp,
          notes: dto.notes,
          isActive: dto.isActive,
          customer: dto.customer
            ? { customerClass: dto.customer.customerClass, priceList: listCode ? { id: '', code: listCode, name: '' } : null, creditLimit: dto.customer.creditLimit, paymentTermDays: dto.customer.paymentTermDays, salesman: null, cod: dto.customer.cod ?? false }
            : null,
          supplier: dto.supplier,
        }, dto.customer ? salesmanName : null);
        const changes = diff(comparable(current, currentSalesman), next);
        return Object.keys(changes).length ? { rowNo: row.rowNo, key, action: 'UPDATE', errors: [], changes } : { rowNo: row.rowNo, key, action: 'UNCHANGED', errors: [] };
      }),
    );
  }

  async apply(tx: Tx, actor: Actor, rows: RawRow[], plan: PlannedRow[]) {
    const todo = new Set(plan.filter((p) => p.action === 'CREATE' || p.action === 'UPDATE').map((p) => p.rowNo));
    for (const { row, dto, current } of await this.parse(tx, actor, rows)) {
      if (dto && todo.has(row.rowNo)) await this.partners.upsert(tx, actor, current?.id ?? null, dto);
    }
    return {};
  }

  async exportRows(actor: Actor) {
    const rows = await this.prisma.partner.findMany({ where: { companyId: actor.companyId }, include: partnerInclude, orderBy: { code: 'asc' } });
    const usernames = await this.users.usernames(this.prisma, actor.companyId, rows.map((r) => r.customer?.salesmanId ?? ''));
    return rows.map((r) => toDto(r)).map((p) => ({
      kode: p.code,
      nama: p.name,
      pelanggan: p.isCustomer ? 'ya' : 'tidak',
      supplier: p.isSupplier ? 'ya' : 'tidak',
      telepon: p.phone ?? '',
      email: p.email ?? '',
      npwp: p.npwp ?? '',
      kelas_pelanggan: p.customer?.customerClass ?? '',
      daftar_harga: p.customer?.priceList?.code ?? '',
      limit_kredit: p.customer ? p.customer.creditLimit.replace(/\.00$/, '') : '',
      termin_pelanggan_hari: p.customer ? String(p.customer.paymentTermDays) : '',
      termin_supplier_hari: p.supplier ? String(p.supplier.paymentTermDays) : '',
      lead_time_hari: p.supplier ? String(p.supplier.leadTimeDays) : '',
      toleransi_lebih_kirim: p.supplier ? String(Number(p.supplier.overReceiptPct)) : '',
      salesman: p.customer?.salesman ? (usernames.get(p.customer.salesman.id) ?? '') : '',
      catatan: p.notes ?? '',
      aktif: p.isActive ? 'ya' : 'tidak',
    }));
  }
}

@Injectable()
export class AddressesImporter implements DataImporter, OnModuleInit {
  readonly entity = 'addresses' as const;
  readonly label = 'Alamat mitra';
  readonly columns: ImportColumnDto[] = [
    { key: 'kode_mitra', header: 'kode_mitra', required: true, example: 'PLG-0001' },
    { key: 'label', header: 'label', required: true, example: 'Toko utama', note: 'Unik per mitra; label sama = ubah alamat itu' },
    { key: 'penerima', header: 'penerima', required: false, example: 'Ibu Sri' },
    { key: 'telepon', header: 'telepon', required: false, example: '081234567890' },
    { key: 'alamat', header: 'alamat', required: true, example: 'Jl. Raya Bekasi No. 10, RT 02/RW 05' },
    { key: 'kota', header: 'kota', required: false, example: 'Bekasi' },
    { key: 'utama', header: 'utama', required: false, example: 'ya', note: 'ya/tidak' },
    { key: 'aktif', header: 'aktif', required: false, example: 'ya', note: 'kosong = ya' },
  ];

  constructor(
    private readonly registry: DataHubRegistry,
    private readonly prisma: PrismaService,
    private readonly partners: PartnersService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private async parse(tx: Tx, actor: Actor, rows: RawRow[]) {
    const codes = rows.map((r) => (r.values.kode_mitra ?? '').trim().toUpperCase()).filter(Boolean);
    const partners = await tx.partner.findMany({ where: { companyId: actor.companyId, code: { in: codes } }, include: { addresses: true } });
    const byCode = new Map(partners.map((p) => [p.code, p]));
    return rows.map((r) => {
      const v = r.values;
      const c = new CellErrors();
      const code = c.require(v.kode_mitra, 'kode_mitra').toUpperCase();
      const partner = code ? byCode.get(code) : undefined;
      if (code && !partner) c.errors.push(`Mitra ${code} tidak ditemukan (impor mitra dulu)`);
      const parsed = addressInputSchema.safeParse({
        label: v.label ?? '',
        recipient: v.penerima,
        phone: v.telepon,
        address: v.alamat ?? '',
        city: v.kota,
        isPrimary: c.take(parseBool(v.utama, 'utama')) ?? false,
        isActive: c.take(parseBool(v.aktif, 'aktif', true)) ?? true,
      });
      if (!parsed.success) c.errors.push(...zodErrors(parsed.error.issues));
      const dto = parsed.success && c.errors.length === 0 ? parsed.data : null;
      const current = partner && dto ? (partner.addresses.find((a) => a.label.toLowerCase() === dto.label.toLowerCase()) ?? null) : null;
      return { row: r, dto, partner: partner ?? null, current, errors: c.errors, key: `${code}/${(v.label ?? '').trim()}` };
    });
  }

  async plan(tx: Tx, actor: Actor, rows: RawRow[]): Promise<PlannedRow[]> {
    return markDuplicates(
      (await this.parse(tx, actor, rows)).map(({ row, dto, current, errors, key }): PlannedRow => {
        if (!dto) return { rowNo: row.rowNo, key, action: 'ERROR', errors };
        if (!current) return { rowNo: row.rowNo, key, action: 'CREATE', errors: [] };
        const before = { penerima: current.recipient, telepon: current.phone, alamat: current.address, kota: current.city, utama: current.isPrimary, aktif: current.isActive };
        const after = { penerima: dto.recipient, telepon: dto.phone, alamat: dto.address, kota: dto.city, utama: dto.isPrimary, aktif: dto.isActive };
        const changes = diff(before, after);
        return Object.keys(changes).length ? { rowNo: row.rowNo, key, action: 'UPDATE', errors: [], changes } : { rowNo: row.rowNo, key, action: 'UNCHANGED', errors: [] };
      }),
    );
  }

  async apply(tx: Tx, actor: Actor, rows: RawRow[], plan: PlannedRow[]) {
    const todo = new Set(plan.filter((p) => p.action === 'CREATE' || p.action === 'UPDATE').map((p) => p.rowNo));
    for (const { row, dto, partner, current } of await this.parse(tx, actor, rows)) {
      if (dto && partner && todo.has(row.rowNo)) await this.partners.upsertAddress(tx, partner.id, current?.id ?? null, dto);
    }
    return {};
  }

  async exportRows(actor: Actor) {
    const rows = await this.prisma.partnerAddress.findMany({
      where: { partner: { companyId: actor.companyId } },
      include: { partner: { select: { code: true } } },
      orderBy: [{ partner: { code: 'asc' } }, { label: 'asc' }],
    });
    return rows.map((a) => ({
      kode_mitra: a.partner.code,
      label: a.label,
      penerima: a.recipient ?? '',
      telepon: a.phone ?? '',
      alamat: a.address,
      kota: a.city ?? '',
      utama: a.isPrimary ? 'ya' : 'tidak',
      aktif: a.isActive ? 'ya' : 'tidak',
    }));
  }
}
