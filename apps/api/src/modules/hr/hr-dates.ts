/** Today's date in Indonesia's western time zone (WIB, UTC+7), as YYYY-MM-DD. */
export const todayWib = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
