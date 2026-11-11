import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type {
  AddressDto,
  AddressInputDto,
  Paginated,
  PartnerDto,
  PartnerInputDto,
  PartnerListQuery,
} from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { PricingFacade } from '../../pricing/public/pricing.facade.js';
import { UsersFacade } from '../../users/public/users.facade.js';
import { assertHasRole, normalizePrimary } from '../domain/partner.js';

type Db = Tx | PrismaService;

export const partnerInclude = {
  customer: { include: { priceList: { select: { id: true, code: true, name: true } } } },
  supplier: true,
  addresses: { orderBy: [{ isPrimary: 'desc' }, { label: 'asc' }] },
} satisfies Prisma.PartnerInclude;
type PartnerRow = Prisma.PartnerGetPayload<{ include: typeof partnerInclude }>;

@Injectable()
export class PartnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingFacade,
    private readonly users: UsersFacade,
  ) {}

  async list(actor: Actor, q: PartnerListQuery): Promise<Paginated<PartnerDto>> {
    const where: Prisma.PartnerWhereInput = {
      companyId: actor.companyId,
      ...(q.role === 'customer' ? { isCustomer: true } : q.role === 'supplier' ? { isSupplier: true } : {}),
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.q
        ? { OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { name: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q } }] }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.partner.findMany({ where, include: partnerInclude, orderBy: { code: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.partner.count({ where }),
    ]);
    const names = await this.users.names(this.prisma, actor.companyId, rows.map((r) => r.customer?.salesmanId ?? '').filter(Boolean));
    return { data: rows.map((r) => toDto(r, names)), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async get(actor: Actor, id: string, db: Db = this.prisma): Promise<PartnerDto> {
    const row = await db.partner.findFirst({ where: { id, companyId: actor.companyId }, include: partnerInclude });
    if (!row) throw new DomainError('CORE_PARTNER_NOT_FOUND', 'Mitra tidak ditemukan.');
    const names = await this.users.names(db, actor.companyId, row.customer?.salesmanId ? [row.customer.salesmanId] : []);
    return toDto(row, names);
  }

  /** Create or update one partner with its profiles. Shared by the API and the Data Hub importer. */
  async upsert(tx: Tx, actor: Actor, id: string | null, dto: PartnerInputDto): Promise<string> {
    assertHasRole(dto);
    const listId = dto.customer?.priceListId;
    if (listId && ![...(await this.pricing.listsByCode(tx, actor.companyId)).values()].some((l) => l.id === listId)) {
      throw new DomainError('CORE_PRICE_LIST_NOT_FOUND', 'Daftar harga tidak ditemukan.');
    }
    const base = {
      code: dto.code,
      name: dto.name,
      isCustomer: dto.isCustomer,
      isSupplier: dto.isSupplier,
      phone: dto.phone,
      email: dto.email,
      npwp: dto.npwp,
      notes: dto.notes,
      isActive: dto.isActive,
    };
    const customer = dto.isCustomer && dto.customer
      ? { customerClass: dto.customer.customerClass, priceListId: dto.customer.priceListId, creditLimit: new Prisma.Decimal(dto.customer.creditLimit), paymentTermDays: dto.customer.paymentTermDays, salesmanId: dto.customer.salesmanId ?? null, cod: dto.customer.cod ?? false }
      : null;
    if (customer?.salesmanId && !(await this.users.names(tx, actor.companyId, [customer.salesmanId])).has(customer.salesmanId)) {
      throw new DomainError('CORE_SALESMAN_NOT_FOUND', 'Salesman tidak ditemukan.');
    }
    const supplier = dto.isSupplier && dto.supplier
      ? { paymentTermDays: dto.supplier.paymentTermDays, leadTimeDays: dto.supplier.leadTimeDays, overReceiptPct: new Prisma.Decimal(dto.supplier.overReceiptPct) }
      : null;
    try {
      if (!id) {
        id = uuidv7();
        await tx.partner.create({
          data: {
            id,
            companyId: actor.companyId,
            ...base,
            ...(customer ? { customer: { create: customer } } : {}),
            ...(supplier ? { supplier: { create: supplier } } : {}),
          },
        });
        return id;
      }
      await tx.partner.update({ where: { id }, data: { ...base, version: { increment: 1 }, updatedAt: new Date() } });
      if (customer) await tx.customerProfile.upsert({ where: { partnerId: id }, create: { partnerId: id, ...customer }, update: customer });
      else await tx.customerProfile.deleteMany({ where: { partnerId: id } });
      if (supplier) await tx.supplierProfile.upsert({ where: { partnerId: id }, create: { partnerId: id, ...supplier }, update: supplier });
      else await tx.supplierProfile.deleteMany({ where: { partnerId: id } });
      return id;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new DomainError('CORE_DUPLICATE_PARTNER_CODE', `Kode mitra ${dto.code} sudah dipakai.`);
      }
      throw e;
    }
  }

  save(actor: Actor, id: string | null, dto: PartnerInputDto, version?: number): Promise<PartnerDto> {
    return this.prisma.tx(async (tx) => {
      let before: PartnerDto | null = null;
      if (id) {
        before = await this.get(actor, id, tx);
        if (version !== undefined && version !== before.version) {
          throw new DomainError('CORE_PARTNER_VERSION_CONFLICT', 'Mitra sudah diubah orang lain. Muat ulang halaman.');
        }
      }
      const savedId = await this.upsert(tx, actor, id, dto);
      const after = await this.get(actor, savedId, tx);
      await this.audit.record(tx, actor, { action: id ? 'UPDATE' : 'CREATE', entity: 'core.partner', entityId: savedId, before, after });
      return after;
    });
  }

  // ─── Addresses (CORE-R19) ─────────────────────────────────────────────

  /** Create or update an address by (partner, label), then re-normalize the primary flag. */
  async upsertAddress(tx: Tx, partnerId: string, addressId: string | null, dto: AddressInputDto): Promise<string> {
    let id = addressId;
    try {
      if (id) await tx.partnerAddress.update({ where: { id }, data: dto });
      else {
        id = uuidv7();
        await tx.partnerAddress.create({ data: { id, partnerId, ...dto } });
      }
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new DomainError('CORE_DUPLICATE_ADDRESS_LABEL', `Label alamat "${dto.label}" sudah ada untuk mitra ini.`);
      }
      throw e;
    }
    const all = await tx.partnerAddress.findMany({ where: { partnerId } });
    const normalized = normalizePrimary(all, dto.isPrimary ? id! : undefined);
    for (const a of normalized) {
      const orig = all.find((x) => x.id === a.id)!;
      if (orig.isPrimary !== a.isPrimary) await tx.partnerAddress.update({ where: { id: a.id }, data: { isPrimary: a.isPrimary } });
    }
    return id!;
  }

  saveAddress(actor: Actor, partnerId: string, addressId: string | null, dto: AddressInputDto): Promise<PartnerDto> {
    return this.prisma.tx(async (tx) => {
      await this.get(actor, partnerId, tx);
      if (addressId && !(await tx.partnerAddress.count({ where: { id: addressId, partnerId } }))) {
        throw new DomainError('CORE_ADDRESS_NOT_FOUND', 'Alamat tidak ditemukan.');
      }
      const id = await this.upsertAddress(tx, partnerId, addressId, dto);
      await this.audit.record(tx, actor, { action: addressId ? 'UPDATE' : 'CREATE', entity: 'core.partner_address', entityId: id, after: dto });
      return this.get(actor, partnerId, tx);
    });
  }
}

function toAddress(a: PartnerRow['addresses'][number]): AddressDto {
  return { id: a.id, label: a.label, recipient: a.recipient, phone: a.phone, address: a.address, city: a.city, isPrimary: a.isPrimary, isActive: a.isActive };
}

export function toDto(r: PartnerRow, names: Map<string, string> = new Map()): PartnerDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    isCustomer: r.isCustomer,
    isSupplier: r.isSupplier,
    phone: r.phone,
    email: r.email,
    npwp: r.npwp,
    notes: r.notes,
    isActive: r.isActive,
    version: r.version,
    customer: r.customer
      ? {
          customerClass: r.customer.customerClass as NonNullable<PartnerDto['customer']>['customerClass'],
          priceList: r.customer.priceList,
          creditLimit: r.customer.creditLimit.toFixed(2),
          paymentTermDays: r.customer.paymentTermDays,
          salesman: r.customer.salesmanId ? { id: r.customer.salesmanId, name: names.get(r.customer.salesmanId) ?? '?' } : null,
          cod: r.customer.cod,
        }
      : null,
    supplier: r.supplier ? { paymentTermDays: r.supplier.paymentTermDays, leadTimeDays: r.supplier.leadTimeDays, overReceiptPct: r.supplier.overReceiptPct.toString() } : null,
    addresses: r.addresses.map(toAddress),
  };
}
