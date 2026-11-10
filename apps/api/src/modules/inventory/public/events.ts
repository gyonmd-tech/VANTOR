/** Events published by the inventory module (spec m2-inventory C11). */
export const InventoryEvents = {
  /** One per posting (document): basis of the stock journals in Accounting (M4). */
  StockPosted: 'inventory.StockPosted',
} as const;

export type StockPostedPayload = {
  movementType: string;
  sourceType: string;
  sourceId: string;
  sourceNo: string;
  /** Signed value (qty × unit cost), 2 decimals. A transfer nets to 0. */
  value: string;
  lines: { productId: string; warehouseId: string; qtyBase: string; unitCost: string }[];
};
