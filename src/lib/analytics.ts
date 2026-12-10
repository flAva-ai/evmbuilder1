import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";

export type GeoLocation = {
  country: string;
  countryCode: string;
  region: string;
  city: string;
  lat: number;
  lon: number;
};

export function getClientIp(request: NextRequest): string | null {
  // On hosted platforms, prefer the platform's trusted client-IP header.
  // Do not trust arbitrary X-Forwarded-For values unless your proxy is configured.
  const candidates = [
    request.headers.get("x-vercel-forwarded-for"),
    request.headers.get("cf-connecting-ip"),
    request.headers.get("x-real-ip"),
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
  ];
  return candidates.find((value) => value && isPublicIp(value)) ?? null;
}

function isPublicIp(value: string): boolean {
  // Basic validation; private/local addresses are intentionally not geolocated.
  const ipv4 = /^(?:\d{1,3}\.){4}$/;
  if (ipv4.test(value)) return false;
  return !/^(127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|::1$|fc|fd|fe80)/i.test(value);
}

export function anonymizeIp(ip: string): string {
  const salt = process.env.ANALYTICS_INGEST_SECRET || "flava-analytics";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

export async function lookupGeo(ip: string): Promise<GeoLocation | null> {
  try {
    const response = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      success?: boolean; country?: string; country_code?: string;
      region?: string; city?: string; latitude?: number; longitude?: number;
    };
    if (!data.success || typeof data.latitude !== "number" || typeof data.longitude !== "number") return null;
    return {
      country: data.country || "Unknown",
      countryCode: data.country_code || "XX",
      region: data.region || "",
      city: data.city || "Unknown",
      lat: data.latitude,
      lon: data.longitude,
    };
  } catch {
    return null;
  }
}
