import { parse } from "csv-parse/sync";

import type { ImportedBusiness } from "@/lib/types";

const WEBSITE_KEYS = ["website", "url", "website_url", "site"];
const NAME_KEYS = ["name", "business", "business_name", "company"];

function normalizedHeader(value: string) {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function normalizeWebsite(value: string) {
  const raw = value.trim();
  if (!raw) throw new Error("A website URL is required.");
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  const url = new URL(withScheme);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`Only http and https websites are supported: ${raw}`);
  }
  url.hash = "";
  if (url.pathname === "/" && !url.search) return url.origin;
  return url.toString().replace(/\/$/, "");
}

function fallbackName(website: string) {
  return new URL(website).hostname
    .replace(/^www\./, "")
    .split(".")[0]
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join(" ");
}

export function parseBusinessCsv(csv: string): ImportedBusiness[] {
  if (!csv.trim()) throw new Error("The CSV is empty.");
  if (csv.length > 100_000) throw new Error("The CSV is too large. Keep it under 100 KB.");

  const rows = parse(csv, {
    bom: true,
    columns: (headers: string[]) => headers.map(normalizedHeader),
    skip_empty_lines: true,
    trim: true,
    max_record_size: 20_000,
  }) as Record<string, string>[];

  if (rows.length === 0) throw new Error("The CSV has no business rows.");
  if (rows.length > 100) throw new Error("Import up to 100 businesses at a time.");

  const seen = new Set<string>();
  const businesses: ImportedBusiness[] = [];

  for (const row of rows) {
    const websiteValue = WEBSITE_KEYS.map((key) => row[key]).find(Boolean);
    if (!websiteValue) {
      throw new Error("Add a website or url column to the CSV.");
    }
    const website = normalizeWebsite(websiteValue);
    const dedupeKey = website.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const name = NAME_KEYS.map((key) => row[key]).find(Boolean)?.trim() || fallbackName(website);
    businesses.push({
      name: name.slice(0, 160),
      website,
      location: (row.location || row.city || "").trim().slice(0, 160),
      industry: (row.industry || row.category || "").trim().slice(0, 160),
    });
  }

  return businesses;
}
