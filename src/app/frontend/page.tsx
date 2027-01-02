import type { Metadata } from "next";
import { FrontendWorkspace } from "@/components/frontend/FrontendWorkspace";

export const metadata: Metadata = {
  title: "Frontend builder · Flava",
  description: "Design a Next.js app as a graph of nodes and get typed TypeScript code.",
};

export default function FrontendPage() {
  return <FrontendWorkspace />;
}
