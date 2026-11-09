import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type { Tx } from '../../../../platform/prisma/prisma.service.js';
import { OrganizationFacade } from '../../organization/public/organization.facade.js';
import {
  DEFAULT_PATTERN,
  NO_BRANCH,
  formatDocumentNumber,
  periodKey,
  type ResetPeriod,
} from '../domain/document-number.js';

export type NextNumberInput = {
  companyId: string;
  docType: string;
  branchId: string | null;
  date: Date;
};

/**
 * Gap-free document numbers (ADR-010, CORE-R12). MUST be called inside the transaction that saves
 * the document: the counter row stays locked until commit, and a rollback returns the number.
 */
@Injectable()
export class NumberingFacade {
  constructor(private readonly org: OrganizationFacade) {}

  async next(tx: Tx, input: NextNumberInput): Promise<string> {
    const format = await tx.documentFormat.findUnique({
      where: { companyId_docType: { companyId: input.companyId, docType: input.docType } },
    });
    const pattern = format?.pattern ?? DEFAULT_PATTERN;
    const reset = (format?.resetPeriod ?? 'MONTHLY') as ResetPeriod;

    let branchCode: string | null = null;
    if (input.branchId) {
      branchCode = await this.org.branchCode(tx, input.companyId, input.branchId);
      if (!branchCode) throw new DomainError('CORE_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
    }

    const key = periodKey(reset, input.date);
    const rows = await tx.$queryRaw<{ last_no: number }[]>`
      INSERT INTO core.document_sequences (company_id, doc_type, branch_id, period_key, last_no)
      VALUES (${input.companyId}::uuid, ${input.docType}, ${input.branchId ?? NO_BRANCH}::uuid, ${key}, 1)
      ON CONFLICT (company_id, doc_type, branch_id, period_key)
      DO UPDATE SET last_no = core.document_sequences.last_no + 1
      RETURNING last_no`;
    const seq = rows[0]!.last_no;
    return formatDocumentNumber(pattern, { type: input.docType, branchCode, date: input.date, seq });
  }
}
