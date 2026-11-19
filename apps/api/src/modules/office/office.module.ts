import { Controller, Get, Headers, HttpException, HttpStatus, Module, Query, Res } from '@nestjs/common';
import { officeReplayQuerySchema, P, type OfficeEvent } from '@vantor/contracts';
import type { Response } from 'express';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import type { PermissionDef } from '../../platform/permissions/permission-registry.js';
import { EventStreamHub, MAX_STREAMS_PER_USER, type Subscriber } from './application/event-stream.hub.js';
import { OfficeReplayService } from './application/office-replay.service.js';
import { HrModule } from '../hr/hr.module.js';
import { clock } from '@vantor/domain-kit';

export const OFFICE_PERMISSIONS: PermissionDef[] = [{ key: P.office.view, description: 'Kantor 3D: putar ulang hari & pantau langsung (baca saja)' }];

const HEARTBEAT_MS = 20_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Live office feed (ADR-034): Server-Sent Events, read-only, filtered to the viewer's branches. */
@Controller('events')
class EventStreamController {
  constructor(
    private readonly hub: EventStreamHub,
    private readonly replays: OfficeReplayService,
  ) {}

  @Get('stream')
  @RequirePermission(P.office.view)
  async stream(@CurrentActor() a: Actor, @Headers('last-event-id') lastEventId: string | undefined, @Res() res: Response): Promise<void> {
    if (this.hub.streamsOf(a.userId) >= MAX_STREAMS_PER_USER) {
      throw new HttpException('Kantor 3D sudah terbuka di 3 tab — tutup salah satu dulu', HttpStatus.TOO_MANY_REQUESTS);
    }
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const write = (outboxId: string, e: OfficeEvent) => res.write(`id: ${outboxId}\nevent: office\ndata: ${JSON.stringify(e)}\n\n`);
    const sub: Subscriber = { userId: a.userId, companyId: a.companyId, branchIds: new Set(a.branchIds), send: write };
    res.write('retry: 3000\n: tersambung\n\n');
    // Starting point that no outbox event carries: how many desks are empty for leave today (no id —
    // it must not move the Last-Event-ID cursor).
    const leave = await this.replays.staffOnLeave(a.companyId, clock.today(), new Date().toISOString());
    if (leave) res.write(`event: office\ndata: ${JSON.stringify(leave)}\n\n`);
    if (lastEventId && UUID.test(lastEventId)) {
      for (const { outboxId, event } of await this.hub.since(sub, lastEventId)) write(outboxId, event);
    }
    const unsubscribe = this.hub.subscribe(sub);
    const beat = setInterval(() => res.write(': hb\n\n'), HEARTBEAT_MS);
    res.on('close', () => {
      clearInterval(beat);
      unsubscribe();
    });
  }
}

/** Replay of a business day (spec m9a O5): read-only, from the dbt mart. */
@Controller('office')
class OfficeController {
  constructor(private readonly replays: OfficeReplayService) {}

  @Get('replay/days')
  @RequirePermission(P.office.view)
  days(@CurrentActor() a: Actor) {
    return this.replays.days(a);
  }

  @Get('replay')
  @RequirePermission(P.office.view)
  replay(@CurrentActor() a: Actor, @Query({ schema: officeReplayQuerySchema }) q: { date: string; storeId?: string }) {
    return this.replays.replay(a, q.date, q.storeId);
  }
}

@Module({
  imports: [HrModule],
  controllers: [EventStreamController, OfficeController],
  providers: [EventStreamHub, OfficeReplayService],
  exports: [EventStreamHub],
})
export class OfficeModule {}
