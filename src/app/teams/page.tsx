import type { Metadata } from "next";
import { TeamsView } from "@/components/teams/TeamsView";

export const metadata: Metadata = { title: "Teams · Flava" };

export default function TeamsPage() {
  return <TeamsView />;
}
