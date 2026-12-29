import type { Metadata } from "next";
import { GuideView } from "@/components/guide/GuideView";

export const metadata: Metadata = { title: "Getting started · Flava", description: "A first-time walkthrough of every Flava tool for EVM and Solana." };

export default function GuidePage() {
  return <GuideView />;
}
