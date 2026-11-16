import { Injectable, type OnModuleInit } from '@nestjs/common';
import { P } from '@vantor/contracts';
import { clock } from '@vantor/domain-kit';
import { z } from 'zod';
import { AssistantToolRegistry, defineTool } from '../../platform/assistant/tool-registry.js';
import { TripsService } from './application/trips.service.js';

/** Asisten AI tools of Distribution (ADR-035 §3). No crew names leave the server (AI-R03). */
@Injectable()
export class DistributionAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly trips: TripsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      defineTool({
        name: 'trip_hari_ini',
        description: 'Trip pengiriman pada satu tanggal (bawaan hari ini): status, jumlah tujuan, yang sudah selesai, kendaraan.',
        permission: P.trip.view,
        input: z.object({ tanggal: z.iso.date().optional().describe('YYYY-MM-DD; kosong = hari ini') }),
        step: 'Membaca trip pengiriman…',
        run: async (a, i) => {
          const day = i.tanggal ?? clock.today();
          const r = await this.trips.list(a, { page: 1, pageSize: 50, from: day, to: day });
          return {
            data: { tanggal: day, jumlah: r.meta.total, baris: r.data.map((t) => ({ nomor: t.docNo, status: t.status, tujuan: t.stopCount, selesai: t.doneCount, kendaraan: t.vehicle.plateNo })) },
            table: { title: `Trip ${day} (${r.meta.total})`, columns: ['Trip', 'Status', 'Selesai', 'Kendaraan'], rows: r.data.map((t) => [t.docNo, t.status, `${t.doneCount}/${t.stopCount}`, t.vehicle.plateNo]) },
            source: { label: 'Distribusi › Trip', path: '/distribution/trips', dataAt: new Date().toISOString() },
          };
        },
      }),
    );
    this.registry.registerLookup({
      label: 'Trip',
      permission: P.trip.view,
      find: async (a, docNo) => {
        const r = await this.trips.list(a, { page: 1, pageSize: 5, q: docNo });
        const t = r.data.find((x) => x.docNo.toUpperCase() === docNo.toUpperCase());
        if (!t) return null;
        return {
          data: { jenis: 'Trip', nomor: t.docNo, status: t.status, tanggal: t.tripDate, tujuan: t.stopCount, selesai: t.doneCount, kendaraan: t.vehicle.plateNo },
          table: { title: t.docNo, columns: ['Status', 'Tanggal', 'Selesai', 'Kendaraan'], rows: [[t.status, t.tripDate, `${t.doneCount}/${t.stopCount}`, t.vehicle.plateNo]] },
          source: { label: `Distribusi › ${t.docNo}`, path: `/distribution/trips/${t.id}`, dataAt: new Date().toISOString() },
        };
      },
    });
  }
}
