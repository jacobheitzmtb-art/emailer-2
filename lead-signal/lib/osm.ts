import { normalizeWebsite } from "@/lib/csv";
import type { ImportedBusiness } from "@/lib/types";

export const DISCOVERY_CATEGORIES = [
  { id: "plumbing", label: "Plumbers" },
  { id: "hvac", label: "HVAC contractors" },
  { id: "electrical", label: "Electricians" },
  { id: "roofing", label: "Roofers" },
  { id: "landscaping", label: "Landscapers" },
  { id: "locksmith", label: "Locksmiths" },
  { id: "cleaning", label: "Cleaning services" },
  { id: "pest-control", label: "Pest control" },
  { id: "dentistry", label: "Dentists" },
  { id: "veterinary", label: "Veterinarians" },
  { id: "auto-repair", label: "Auto repair shops" },
  { id: "beauty", label: "Salons and spas" },
] as const;

export type DiscoveryCategory = (typeof DISCOVERY_CATEGORIES)[number]["id"];

const categoryFilters: Record<DiscoveryCategory, Array<[string, string]>> = {
  plumbing: [["craft", "plumber"]],
  hvac: [["craft", "hvac"], ["craft", "air_conditioning"]],
  electrical: [["craft", "electrician"]],
  roofing: [["craft", "roofer"]],
  landscaping: [["craft", "gardener"], ["office", "landscape_architect"]],
  locksmith: [["craft", "locksmith"]],
  cleaning: [["craft", "cleaning"]],
  "pest-control": [["craft", "pest_control"]],
  dentistry: [["amenity", "dentist"]],
  veterinary: [["amenity", "veterinary"]],
  "auto-repair": [["shop", "car_repair"]],
  beauty: [["shop", "hairdresser"], ["shop", "beauty"]],
};

const profileHosts = new Set([
  "facebook.com",
  "instagram.com",
  "linkedin.com",
  "maps.google.com",
  "twitter.com",
  "x.com",
  "yelp.com",
]);

export interface BoundingBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface OverpassElement {
  id?: unknown;
  type?: unknown;
  tags?: unknown;
}

export interface ParsedOverpassBusinesses {
  businesses: ImportedBusiness[];
  matched: number;
}

export function isDiscoveryCategory(value: string): value is DiscoveryCategory {
  return DISCOVERY_CATEGORIES.some((category) => category.id === value);
}

export function discoveryCategoryLabel(category: DiscoveryCategory) {
  return DISCOVERY_CATEGORIES.find((item) => item.id === category)?.label ?? category;
}

export function buildOverpassQuery(category: DiscoveryCategory, bbox: BoundingBox) {
  const coordinates = [bbox.south, bbox.west, bbox.north, bbox.east]
    .map((value) => Number(value.toFixed(6)))
    .join(",");
  const queries = categoryFilters[category]
    .map(([key, value]) => `  nwr["${key}"="${value}"](${coordinates});`)
    .join("\n");

  return `[out:json][timeout:25];\n(\n${queries}\n);\nout center tags 100;`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tagText(tags: Record<string, unknown>, key: string) {
  const value = tags[key];
  return typeof value === "string" ? value.trim() : "";
}

function isIndependentWebsite(website: string) {
  const hostname = new URL(website).hostname.toLowerCase().replace(/^www\./, "");
  return ![...profileHosts].some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

function locationFromTags(tags: Record<string, unknown>, fallback: string) {
  const city = tagText(tags, "addr:city") || tagText(tags, "addr:place");
  const state = tagText(tags, "addr:state");
  return [city, state].filter(Boolean).join(", ") || fallback;
}

function completeness(tags: Record<string, unknown>) {
  return ["name", "phone", "contact:phone", "email", "contact:email", "opening_hours"]
    .filter((key) => tagText(tags, key)).length;
}

export function parseOverpassBusinesses(
  payload: unknown,
  category: DiscoveryCategory,
  location: string,
  limit: number,
): ParsedOverpassBusinesses {
  if (!isRecord(payload) || !Array.isArray(payload.elements)) {
    throw new Error("OpenStreetMap returned an unexpected response.");
  }

  const candidates: Array<{ business: ImportedBusiness; rank: number }> = [];
  const seen = new Set<string>();

  for (const element of payload.elements as OverpassElement[]) {
    if (!isRecord(element) || !isRecord(element.tags)) continue;
    const tags = element.tags;
    const rawWebsite =
      tagText(tags, "website") || tagText(tags, "contact:website") || tagText(tags, "url");
    if (!rawWebsite) continue;

    for (const rawCandidate of rawWebsite.split(";").map((value) => value.trim()).filter(Boolean)) {
      try {
        const website = normalizeWebsite(rawCandidate);
        if (!isIndependentWebsite(website)) continue;
        const key = website.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        const fallbackName = new URL(website).hostname
          .replace(/^www\./, "")
          .split(".")[0]
          .replaceAll(/[-_]+/g, " ")
          .replace(/\b\w/g, (letter) => letter.toUpperCase());
        candidates.push({
          rank: completeness(tags),
          business: {
            name: (tagText(tags, "name") || tagText(tags, "brand") || fallbackName).slice(0, 160),
            website,
            location: locationFromTags(tags, location).slice(0, 160),
            industry: discoveryCategoryLabel(category).slice(0, 160),
          },
        });
        break;
      } catch {
        // Ignore malformed or non-web listing URLs.
      }
    }
  }

  candidates.sort((a, b) => b.rank - a.rank || a.business.name.localeCompare(b.business.name));
  return {
    businesses: candidates.slice(0, Math.max(1, Math.min(limit, 25))).map(({ business }) => business),
    matched: payload.elements.length,
  };
}
