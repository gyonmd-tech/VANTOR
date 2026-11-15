import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { OfficeEvent } from '@vantor/contracts';
import type { DomainEvent } from '../../../platform/outbox/domain-event.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { OrganizationFacade } from '../../core/organization/public/organization.facade.js';
import { toOfficeEvent, uuidv7Floor } from './office-events.js';

export type Subscriber = {
  userId: string;
  companyId: string;
  branchIds: ReadonlySet<string>;
  send: (outboxId: string, e: OfficeEvent) => void;
};

type Row = { id: string; company_id: string; payload: DomainEvent };

const POLL_MS = 1000;
/** Transactions commit out of id order; re-read this much history each poll (ids seen are skipped). */
const LATE_COMMIT_MS = 90_000;
const BATCH = 500;
export const MAX_STREAMS_PER_USER = 3;
const CODES_TTL_MS = 5 * 60_000;

/**
 * Live office feed (ADR-034): one poller per API instance reads committed outbox rows — whatever
 * their processing status — and fans them out to the connected viewers of each company, filtered
 * to the branches each viewer may access.
 */
@Injectable()
export class EventStreamHub implements OnModuleDestroy {
  private readonly log = new Logger('EventStreamHub');
  private readonly subs = new Set<Subscriber>();
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  /** Ids already delivered within the late-commit window → time first seen. */
  private seen = new Map<string, number>();
  private codes = new Map<string, { at: number; byId: Map<string, string> }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrganizationFacade,
  ) {}

  streamsOf(userId: string): number {
    let n = 0;
    for (const s of this.subs) if (s.userId === userId) n++;
    return n;
  }

  subscribe(s: Subscriber): () => void {
    this.subs.add(s);
    if (!this.timer) {
      // Start "now": a new viewer gets what happens from here (missed events come via Last-Event-ID).
      this.seen.clear();
      this.timer = setInterval(() => void this.tick(), POLL_MS);
    }
    return () => {
      this.subs.delete(s);
      if (!this.subs.size && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    };
  }

  /** Events of one company after `lastId` (a reconnect with Last-Event-ID), oldest first. */
  async since(s: Subscriber, lastId: string): Promise<{ outboxId: string; event: OfficeEvent }[]> {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT id::text, company_id::text, payload FROM core.outbox_events
      WHERE company_id = ${s.companyId}::uuid AND id > ${lastId}::uuid
      ORDER BY id LIMIT ${BATCH}`;
    return this.mapRows(rows, s);
  }

  async tick(): Promise<void> {
    if (this.busy || !this.subs.size) return;
    this.busy = true;
    try {
      const now = Date.now();
      const rows = await this.prisma.$queryRaw<Row[]>`
        SELECT id::text, company_id::text, payload FROM core.outbox_events
        WHERE id > ${uuidv7Floor(now - LATE_COMMIT_MS)}::uuid
        ORDER BY id LIMIT ${BATCH * 4}`;
      const fresh = rows.filter((r) => !this.seen.has(r.id));
      for (const r of fresh) this.seen.set(r.id, now);
      for (const [id, at] of this.seen) if (now - at > LATE_COMMIT_MS * 2) this.seen.delete(id);
      if (!fresh.length) return;
      for (const s of this.subs) {
        for (const { outboxId, event } of await this.mapRows(fresh, s)) {
          try {
            s.send(outboxId, event);
          } catch {
            /* a closed socket is removed by its own close handler */
          }
        }
      }
    } catch (err) {
      this.log.warn(`poll failed: ${(err as Error).message}`);
    } finally {
      this.busy = false;
    }
  }

  private async mapRows(rows: Row[], s: Subscriber): Promise<{ outboxId: string; event: OfficeEvent }[]> {
    const mine = rows.filter((r) => r.company_id === s.companyId && (r.payload.branchId === null || s.branchIds.has(r.payload.branchId)));
    if (!mine.length) return [];
    const codes = await this.branchCodes(s.companyId);
    const out: { outboxId: string; event: OfficeEvent }[] = [];
    for (const r of mine) {
      const event = toOfficeEvent(r.payload, (id) => (id ? (codes.get(id) ?? null) : null));
      if (event) out.push({ outboxId: r.id, event });
    }
    return out;
  }

  private async branchCodes(companyId: string): Promise<Map<string, string>> {
    const hit = this.codes.get(companyId);
    if (hit && Date.now() - hit.at < CODES_TTL_MS) return hit.byId;
    const byCode = await this.org.branchIdsByCode(this.prisma, companyId);
    const byId = new Map([...byCode].map(([code, id]) => [id, code]));
    this.codes.set(companyId, { at: Date.now(), byId });
    return byId;
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.subs.clear();
  }
}
