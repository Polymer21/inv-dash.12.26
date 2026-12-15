import { z } from "zod";

const dimensionValue = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
});

export const feedSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string().datetime(),
  source: z.object({
    system: z.string(),
    organizationId: z.string(),
    lastSyncAt: z.string().datetime(),
    status: z.enum(["ok", "error"]),
    message: z.string().nullable(),
  }),
  dimensions: z.object({
    railBase: z.array(dimensionValue),
    condition: z.array(dimensionValue),
    productType: z.array(dimensionValue),
    region: z.array(dimensionValue),
    length: z.array(dimensionValue).default([]),
  }),
  warehouses: z.array(
    z.object({
      id: z.string(),
      zohoWarehouseId: z.string().optional(),
      name: z.string(),
      address: z.object({
        line1: z.string(),
        city: z.string(),
        state: z.string(),
        zip: z.string(),
      }),
      lat: z.number(),
      lng: z.number(),
      region: z.string(),
      tracksStock: z.boolean(),
      lastSyncedAt: z.string().datetime(),
    }),
  ),
  skus: z.array(
    z.object({
      sku: z.string(),
      zohoItemId: z.string().optional(),
      name: z.string(),
      description: z.string().optional(),
      railBase: z.string(),
      condition: z.string(),
      productType: z.string(),
      length: z.string().nullable().optional(),
      relayGrade: z.string().nullable().optional(),
      unit: z.string(),
    }),
  ),
  stock: z.array(
    z.object({
      sku: z.string(),
      warehouseId: z.string(),
      unitsOnHand: z.number(),
    }),
  ),
});

export type Feed = z.infer<typeof feedSchema>;
export type Warehouse = Feed["warehouses"][number];
export type Sku = Feed["skus"][number];

export type WarehouseConfig = {
  warehouses: Array<{
    id: string;
    name: string;
    matchNames?: string[];
    address: Warehouse["address"];
    lat: number;
    lng: number;
    region: string;
    regionLabel?: string;
  }>;
};
