import { z } from "zod";

import { addDiscoveredBusinesses } from "@/lib/db";
import { discoverBusinesses } from "@/lib/discovery";
import { isDiscoveryCategory } from "@/lib/osm";

export const runtime = "nodejs";

const payloadSchema = z.object({
  category: z.string().min(1).max(40),
  location: z.string().trim().min(2).max(120),
  limit: z.number().int().min(1).max(25).default(5),
});

let discoveryActive = false;

export async function POST(request: Request) {
  if (discoveryActive) {
    return Response.json({ error: "A map search is already running. Let it finish before starting another." }, { status: 409 });
  }

  try {
    if (!request.headers.get("content-type")?.includes("application/json")) {
      return Response.json({ error: "Send discovery criteria as JSON." }, { status: 415 });
    }
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 2_000) {
      return Response.json({ error: "The discovery request is too large." }, { status: 413 });
    }
    const payload = payloadSchema.parse(await request.json());
    if (!isDiscoveryCategory(payload.category)) {
      return Response.json({ error: "Choose a supported service-business category." }, { status: 400 });
    }

    discoveryActive = true;
    const discovered = await discoverBusinesses(payload.category, payload.location, payload.limit);
    const ids = addDiscoveredBusinesses(discovered.businesses);
    return Response.json({
      imported: ids.length,
      duplicates: discovered.businesses.length - ids.length,
      eligible: discovered.businesses.length,
      matched: discovered.matched,
      location: discovered.location,
      cached: discovered.cached,
      ids,
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The map search could not finish.";
    return Response.json({ error: message }, { status: 400 });
  } finally {
    discoveryActive = false;
  }
}
