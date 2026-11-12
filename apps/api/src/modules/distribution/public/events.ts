/** Events published by the distribution module (architect m6): dashboards & the 3D office (M9) listen. */
export const DistributionEvents = {
  TripDeparted: 'distribution.TripDeparted',
  TripSettled: 'distribution.TripSettled',
} as const;

export type TripEventPayload = {
  tripId: string;
  docNo: string;
  branchId: string;
  vehicleId: string;
  driverId: string;
  date: string; // YYYY-MM-DD
};
