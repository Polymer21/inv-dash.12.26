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
    family: z.array(dimensionValue),
    condition: z.array(dimensionValue),
    section: z.array(dimensionValue),
    grade: z.array(dimensionValue).default([]),
    productType: z.array(dimensionValue),
    finish: z.array(dimensionValue).default([]),
    length: z.array(dimensionValue).default([]),
    base: z.array(dimensionValue).default([]),
    region: z.array(dimensionValue),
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
      lat: z.number().nullable(),
      lng: z.number().nullable(),
      mapped: z.boolean().default(true),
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
      family: z.string(),
      section: z.number().nullable(),
      sectionLabel: z.string().nullable(),
      base: z.string().nullable(),
      condition: z.string().nullable(),
      grade: z.string().nullable(),
      productType: z.string().nullable(),
      finish: z.string().nullable(),
      length: z.string().nullable(),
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
  diagnostics: z
    .object({
      skippedZero: z.number(),
      skippedIgnored: z.number(),
    })
    .optional(),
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
  ignoreLocations?: string[];
};
