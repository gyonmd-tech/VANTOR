import path from 'node:path';
import { z } from 'zod';

// Load the monorepo root .env once (values already in the environment win).
try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* provided by shell / CI */
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  API_PORT: z.coerce.number().int().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(12),
  OUTBOX_WORKER: z.enum(['on', 'off']).default('on'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  /** ADR-030: honour the simulator's `x-sim-date` (never in production). */
  SIMULATION_ENABLED: z.enum(['true', 'false']).default('false'),
  /** ADR-035: encrypts the Asisten AI provider key at rest (any long random string). */
  AI_SETTINGS_KEY: z.string().min(16).optional(),
  /** ADR-040: encrypts HR sensitive data (NIK, NPWP, rekening, alamat) at rest. */
  HR_DATA_KEY: z.string().min(16).optional(),
  /** Public demo (docs/portfolio/demo-online.md): closes admin & account endpoints, pins the business date. */
  DEMO_MODE: z.enum(['true', 'false']).default('false'),
  /** Public demo only: the business "today" (the last simulated day); the time of day stays real. */
  DEMO_TODAY: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Express `trust proxy` (hops or true/false). Hosted behind a proxy the client IP is in X-Forwarded-For. */
  TRUST_PROXY: z.string().default('loopback'),
});

/** Typed, validated configuration. Injected as a provider so tests can override it. */
export class AppConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly databaseUrl: string;
  readonly port: number;
  readonly webOrigin: string;
  readonly sessionTtlMs: number;
  readonly outboxWorker: boolean;
  readonly logLevel: string;
  readonly simulationEnabled: boolean;
  readonly aiSettingsKey: string | null;
  /** Null in production without HR_DATA_KEY: sensitive HR data can then be neither written nor opened. */
  readonly hrDataKey: string | null;
  readonly demoMode: boolean;
  readonly demoToday: string | null;
  readonly trustProxy: boolean | number | string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const e = schema.parse(env);
    this.nodeEnv = e.NODE_ENV;
    this.databaseUrl = e.DATABASE_URL;
    this.port = e.API_PORT;
    this.webOrigin = e.WEB_ORIGIN;
    this.sessionTtlMs = e.SESSION_TTL_HOURS * 3_600_000;
    this.outboxWorker = e.OUTBOX_WORKER === 'on';
    this.logLevel = e.LOG_LEVEL;
    this.simulationEnabled = e.SIMULATION_ENABLED === 'true' && e.NODE_ENV !== 'production';
    this.aiSettingsKey = e.AI_SETTINGS_KEY ?? null;
    this.hrDataKey = e.HR_DATA_KEY ?? (e.NODE_ENV === 'production' ? null : 'vantor-dev-only-hr-data-key-not-for-production');
    this.demoMode = e.DEMO_MODE === 'true';
    this.demoToday = this.demoMode ? (e.DEMO_TODAY ?? null) : null;
    const tp = e.TRUST_PROXY;
    this.trustProxy = tp === 'true' ? true : tp === 'false' ? false : /^\d+$/.test(tp) ? Number(tp) : tp;
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }
}
