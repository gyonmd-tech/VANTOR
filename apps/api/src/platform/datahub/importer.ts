import { Injectable } from '@nestjs/common';
import type { DataHubEntity, ImportAction, ImportColumnDto } from '@vantor/contracts';
import type { Tx } from '../prisma/prisma.service.js';
import type { Actor } from '../auth/actor.js';

/**
 * Data Hub importer contract (ADR-011). Each module that owns data implements one and registers it
 * with DataHubRegistry in onModuleInit — the Data Hub never imports business modules.
 */

/** One spreadsheet row: cell text keyed by column key, already trimmed. */
export type RawRow = { rowNo: number; values: Record<string, string> };

export type PlannedRow = {
  rowNo: number;
  key: string;
  action: ImportAction;
  errors: string[];
  changes?: Record<string, { from: unknown; to: unknown }>;
};

export interface DataImporter {
  readonly entity: DataHubEntity;
  readonly label: string;
  readonly columns: ImportColumnDto[];
  /** Validate every row against the DB and decide CREATE / UPDATE / UNCHANGED / ERROR. No writes. */
  plan(tx: Tx, actor: Actor, rows: RawRow[]): Promise<PlannedRow[]>;
  /** Apply CREATE/UPDATE rows. Called inside the commit transaction after a fresh plan without errors. */
  apply(tx: Tx, actor: Actor, rows: RawRow[], plan: PlannedRow[]): Promise<{ notes?: string[] }>;
  /** Current data as rows keyed by column key (same shape as the template → round-trip). */
  exportRows(actor: Actor): Promise<Record<string, string>[]>;
}

@Injectable()
export class DataHubRegistry {
  private readonly importers = new Map<DataHubEntity, DataImporter>();

  register(importer: DataImporter): void {
    this.importers.set(importer.entity, importer);
  }

  get(entity: DataHubEntity): DataImporter | undefined {
    return this.importers.get(entity);
  }

  list(): DataImporter[] {
    return [...this.importers.values()];
  }
}

/** Collects plan results with shared helpers for duplicate keys inside one file (CORE-R23). */
export function markDuplicates(plan: PlannedRow[]): PlannedRow[] {
  const seen = new Map<string, number>();
  for (const p of plan) {
    const k = p.key.toUpperCase();
    if (!k) continue;
    const first = seen.get(k);
    if (first !== undefined) {
      p.action = 'ERROR';
      p.errors.push(`Kunci "${p.key}" sudah ada di baris ${first} file ini`);
    } else seen.set(k, p.rowNo);
  }
  return plan;
}
