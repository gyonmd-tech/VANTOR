import { clock } from '@vantor/domain-kit';

/** Business today (ADR-030 clock) in Indonesia's western time zone (WIB, UTC+7), as YYYY-MM-DD. */
export const todayWib = () => new Date(clock.now().getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
