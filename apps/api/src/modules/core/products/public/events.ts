/** Events published by the products module. Other modules subscribe by type string. */
export const ProductEvents = {
  Created: 'core.ProductCreated',
  Updated: 'core.ProductUpdated',
} as const;

export type ProductEventPayload = {
  code: string;
  name: string;
  retailPrice: string;
  isActive: boolean;
  changes?: Record<string, { from: unknown; to: unknown }>;
};
