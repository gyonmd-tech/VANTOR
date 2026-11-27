import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { uuidv7 } from '@vantor/domain-kit';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { DEFAULT_COA, DEFAULT_MAPPINGS, typeOfGroup } from '../domain/default-coa.js';

/**
 * Accounts and posting keys added by later modules (e.g. Penggajian) reach companies that already
 * have a chart of accounts. Only missing rows are added; nothing the company changed is touched.
 */
@Injectable()
export class CoaSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger('CoaSync');
  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    const companies = await this.prisma.account.groupBy({ by: ['companyId'] });
    let added = 0;
    for (const { companyId } of companies) {
      await this.prisma.tx(async (tx) => {
        const accounts = await tx.account.findMany({ where: { companyId }, select: { id: true, code: true } });
        const byCode = new Map(accounts.map((a) => [a.code, a.id]));
        for (const a of DEFAULT_COA) {
          if (byCode.has(a.code) || (a.parent && !byCode.has(a.parent))) continue;
          const id = uuidv7();
          await tx.account.create({ data: { id, companyId, code: a.code, name: a.name, type: typeOfGroup(a.group), reportGroup: a.group, parentId: a.parent ? byCode.get(a.parent)! : null, isPostable: a.postable } });
          byCode.set(a.code, id);
          added += 1;
        }
        const mapped = new Set((await tx.accountMapping.findMany({ where: { companyId }, select: { key: true } })).map((m) => m.key));
        for (const [key, code] of Object.entries(DEFAULT_MAPPINGS)) {
          if (mapped.has(key) || !byCode.has(code)) continue;
          await tx.accountMapping.create({ data: { companyId, key, accountId: byCode.get(code)! } });
          added += 1;
        }
      });
    }
    if (added) this.logger.log(`${added} accounts/mappings added`);
  }
}
