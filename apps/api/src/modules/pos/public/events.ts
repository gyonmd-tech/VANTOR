/** Events published by the POS module (architect m7): dashboards, the data platform (M8) and the 3D office (M9) listen. */
export const PosEvents = {
  SessionClosed: 'pos.SessionClosed',
  TerminalDayClosed: 'pos.TerminalDayClosed',
} as const;
