/**
 * Login rate limit: max `limit` failures per key within `windowMs` (docs/foundation/08 §3: 5x / 15 min).
 * Pure and clock-injected for testing. In-memory is fine for a single API instance (M0);
 * move to the DB or Redis when running more than one instance (tracked as tech debt).
 */
export class LoginThrottle {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly limit = 5,
    private readonly windowMs = 15 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  isBlocked(key: string): boolean {
    return this.recent(key).length >= this.limit;
  }

  recordFailure(key: string): void {
    this.failures.set(key, [...this.recent(key), this.now()]);
  }

  /** Failures still allowed before the key is blocked. */
  attemptsLeft(key: string): number {
    return Math.max(0, this.limit - this.recent(key).length);
  }

  /** While blocked: ms until the oldest failure in the window expires (then one attempt frees up). */
  retryAfterMs(key: string): number {
    const r = this.recent(key);
    if (r.length < this.limit) return 0;
    return Math.max(0, r[r.length - this.limit]! + this.windowMs - this.now());
  }

  reset(key: string): void {
    this.failures.delete(key);
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    return (this.failures.get(key) ?? []).filter((t) => t > cutoff);
  }
}
