import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AssistantSource, AssistantTable } from '@vantor/contracts';
import type { Actor } from '../auth/actor.js';

/**
 * Asisten AI tools (ADR-035 §3). Every business module registers its own read-only tools here
 * (like DataHub importers), so a new module — HRD, aftersales, … — extends the assistant without
 * touching it. A tool runs **as the asker**: through the module's own services, with the same
 * permission and branch checks as its HTTP endpoints (AI-R02).
 */
export type ToolOutput = {
  /** What the model reads (compact JSON-able data; codes, numbers, document numbers — AI-R03). */
  data: unknown;
  /** Shown under the answer as is — built from data, never by the model (A7). */
  table?: AssistantTable;
  source: AssistantSource;
};

export type AssistantTool<S extends z.ZodType = z.ZodType> = {
  /** snake_case, Indonesian, stable (the model and the log refer to it). */
  name: string;
  /** Industry-neutral: what it answers, when to use it. */
  description: string;
  /** The asker must hold this permission or the tool is not offered to the model at all. */
  permission: string;
  input: S;
  /** Status line while it runs ("Membaca penjualan…"). */
  step: string;
  run(actor: Actor, input: z.infer<S>): Promise<ToolOutput>;
};

/** Keeps a tool's input typed from its zod schema. */
export function defineTool<S extends z.ZodType>(t: AssistantTool<S>): AssistantTool {
  return t as unknown as AssistantTool;
}

/** A module's way to find one of its documents by number (for the shared `status_dokumen` tool). */
export type DocumentLookup = {
  /** e.g. "PO", "SO", "Faktur", "GR", "Trip". */
  label: string;
  permission: string;
  find(actor: Actor, docNo: string): Promise<ToolOutput | null>;
};

@Injectable()
export class AssistantToolRegistry {
  private readonly tools = new Map<string, AssistantTool>();
  private readonly lookups: DocumentLookup[] = [];

  register(...tools: AssistantTool[]): void {
    for (const t of tools) {
      if (this.tools.has(t.name)) throw new Error(`Assistant tool ${t.name} registered twice`);
      this.tools.set(t.name, t);
    }
  }

  registerLookup(...l: DocumentLookup[]): void {
    this.lookups.push(...l);
  }

  /** Tools this person may use (AI-R02: the rest are never sent to the model). */
  forActor(perms: ReadonlySet<string>): AssistantTool[] {
    return [...this.tools.values()].filter((t) => perms.has(t.permission));
  }

  lookupsFor(perms: ReadonlySet<string>): DocumentLookup[] {
    return this.lookups.filter((l) => perms.has(l.permission));
  }

  all(): AssistantTool[] {
    return [...this.tools.values()];
  }
}

/** JSON Schema of a tool's input for the provider (draft 2020-12 shape most providers accept). */
export function toolInputSchema(t: AssistantTool): Record<string, unknown> {
  const { $schema: _drop, ...schema } = z.toJSONSchema(t.input) as Record<string, unknown>;
  return schema;
}

/** Rupiah, short (for tables built from tool data). */
export const rp = (v: number | string): string => `Rp ${Math.round(Number(v)).toLocaleString('id-ID')}`;
