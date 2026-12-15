import type { ComponentType } from "react";
import { InventoryDashboard } from "./inventory/InventoryPage";

export type DashboardDefinition = {
  id: string;
  title: string;
  pageTitle: string;
  path: string;
  component: ComponentType | null;
};

/** Add a dashboard by appending a row. A null component stays in the nav as "Coming soon". */
export const dashboards: DashboardDefinition[] = [
  {
    id: "inventory",
    title: "Inventory",
    pageTitle: "Inventory Tracking",
    path: "/inventory",
    component: InventoryDashboard,
  },
  { id: "dashboard-2", title: "Dashboard 2", pageTitle: "Dashboard 2", path: "/dashboard-2", component: null },
  { id: "dashboard-3", title: "Dashboard 3", pageTitle: "Dashboard 3", path: "/dashboard-3", component: null },
  { id: "dashboard-4", title: "Dashboard 4", pageTitle: "Dashboard 4", path: "/dashboard-4", component: null },
];
