import type { Metadata } from "next";
import { DashboardView } from "@/components/dashboard/DashboardView";

export const metadata: Metadata = { title: "Deployments · Flava" };

export default function DashboardPage() {
  return <DashboardView />;
}
