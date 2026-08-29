import "server-only";

import { z } from "zod";

import { getDiscoveryCache, setDiscoveryCache } from "@/lib/db";
import {
  buildOverpassQuery,
  parseOverpassBusinesses,
  type BoundingBox,
  type DiscoveryCategory,
} from "@/lib/osm";
import type { ImportedBusiness } from "@/lib/types";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OVERPASS_URLS = [
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];
const USER_AGENT = "LeadSignal/0.2 (local service-business discovery; http://localhost:3000)";
const CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1_000;

const geocodeSchema = z.array(z.object({
  display_name: z.string().min(1),
  lat: z.string(),
  lon: z.string(),
  boundingbox: z.tuple([z.string(), z.string(), z.string(), z.string()]),
}));

interface GeocodedPlace {
  displayName: string;
  bbox: BoundingBox;
}

export interface DiscoveryResult {
  businesses: ImportedBusiness[];
  matched: number;
  location: string;
  cached: boolean;
}

let nominatimQueue: Promise<void> = Promise.resolve();
let lastNominatimStart = 0;
let overpassQueue: Promise<void> = Promise.resolve();

function queued<T>(queue: "nominatim" | "overpass", operation: () => Promise<T>) {
  const previous = queue === "nominatim" ? nominatimQueue : overpassQueue;
  const result = previous.then(async () => {
    if (queue === "nominatim") {
      const delay = Math.max(0, 1_000 - (Date.now() - lastNominatimStart));
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      lastNominatimStart = Date.now();
    }
    return operation();
  });
  const settled = result.then(() => undefined, () => undefined);
  if (queue === "nominatim") nominatimQueue = settled;
  else overpassQueue = settled;
  return result;
}

async function fetchJson(url: string, init: RequestInit, maxBytes: number) {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error("The public map service is busy. Wait a minute and try again.");
    throw new Error(`The public map service returned HTTP ${response.status}.`);
  }
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > maxBytes) throw new Error("The public map response was too large.");
  const text = await response.text();
  if (text.length > maxBytes) throw new Error("The public map response was too large.");
  return JSON.parse(text) as unknown;
}

async function fetchOverpass(body: URLSearchParams) {
  const errors: string[] = [];
  for (const url of OVERPASS_URLS) {
    try {
      return await fetchJson(url, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Referer: "http://localhost:3000/",
          "User-Agent": USER_AGENT,
        },
        body,
      }, 2_000_000);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Unknown Overpass error");
    }
  }
  throw new Error(`The public business map is temporarily unavailable. ${errors.at(-1) || "Try again later."}`);
}

function boundedBox(boundingbox: [string, string, string, string], lat: string, lon: string) {
  let south = Number(boundingbox[0]);
  let north = Number(boundingbox[1]);
  let west = Number(boundingbox[2]);
  let east = Number(boundingbox[3]);
  const centerLat = Number(lat);
  const centerLon = Number(lon);
  if (![south, north, west, east, centerLat, centerLon].every(Number.isFinite)) {
    throw new Error("The location did not resolve to valid map coordinates.");
  }
  if (north - south > 3 || east - west > 4) {
    throw new Error("Choose a city, ZIP code, or metro area instead of a state or country.");
  }
  if (north - south < 0.08) {
    south = centerLat - 0.04;
    north = centerLat + 0.04;
  }
  if (east - west < 0.1) {
    west = centerLon - 0.05;
    east = centerLon + 0.05;
  }
  return { south, west, north, east } satisfies BoundingBox;
}

async function geocode(location: string): Promise<GeocodedPlace> {
  const cacheKey = `nominatim:v1:${location.trim().toLowerCase()}`;
  const cached = getDiscoveryCache<GeocodedPlace>(cacheKey, 30 * 24 * 60 * 60 * 1_000);
  if (cached) return cached;

  return queued("nominatim", async () => {
    const secondLook = getDiscoveryCache<GeocodedPlace>(cacheKey, 30 * 24 * 60 * 60 * 1_000);
    if (secondLook) return secondLook;
    const url = new URL(NOMINATIM_URL);
    url.searchParams.set("q", location);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("addressdetails", "0");
    const payload = geocodeSchema.parse(await fetchJson(url.toString(), {
      headers: {
        Accept: "application/json",
        "Accept-Language": "en",
        Referer: "http://localhost:3000/",
        "User-Agent": USER_AGENT,
      },
    }, 200_000));
    const first = payload[0];
    if (!first) throw new Error("That location was not found. Try a city and state or a ZIP code.");
    const place = {
      displayName: first.display_name,
      bbox: boundedBox(first.boundingbox, first.lat, first.lon),
    };
    setDiscoveryCache(cacheKey, place);
    return place;
  });
}

export async function discoverBusinesses(
  category: DiscoveryCategory,
  location: string,
  limit: number,
): Promise<DiscoveryResult> {
  const normalizedLocation = location.trim().replace(/\s+/g, " ");
  const cacheKey = `overpass:v1:${category}:${normalizedLocation.toLowerCase()}`;
  const cached = getDiscoveryCache<Omit<DiscoveryResult, "cached">>(cacheKey, CACHE_MAX_AGE_MS);
  if (cached) {
    return { ...cached, businesses: cached.businesses.slice(0, limit), cached: true };
  }

  const place = await geocode(normalizedLocation);
  return queued("overpass", async () => {
    const secondLook = getDiscoveryCache<Omit<DiscoveryResult, "cached">>(cacheKey, CACHE_MAX_AGE_MS);
    if (secondLook) {
      return { ...secondLook, businesses: secondLook.businesses.slice(0, limit), cached: true };
    }
    const body = new URLSearchParams({ data: buildOverpassQuery(category, place.bbox) });
    const payload = await fetchOverpass(body);
    const parsed = parseOverpassBusinesses(payload, category, place.displayName, 25);
    const result = {
      businesses: parsed.businesses,
      matched: parsed.matched,
      location: place.displayName,
    };
    setDiscoveryCache(cacheKey, result);
    return { ...result, businesses: result.businesses.slice(0, limit), cached: false };
  });
}
