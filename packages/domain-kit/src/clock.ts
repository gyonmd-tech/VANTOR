/**
 * The business clock (ADR-030). Everything that decides a document date, a due date, an "as of"
 * or an event time reads `clock`, never `new Date()`. In normal use it is the wall clock; the API
 * may install a source that answers a simulated date for one request (simulator only, never in
 * production). Expiry of sessions, tokens and PIN locks keeps using real time on purpose.
 */
let source: () => Date = () => new Date();

/** Calendar date (YYYY-MM-DD) in Asia/Jakarta. */
export function jakartaDateOf(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
}

export const clock = {
  now: (): Date => source(),
  today: (): string => jakartaDateOf(source()),
};

/** Install the clock source (API bootstrap; tests). */
export function setClockSource(fn: () => Date): void {
  source = fn;
}
