import { z } from "zod";

import {
  getBusiness,
  listBusinesses,
  markScanError,
  markScanning,
  saveScanResult,
} from "@/lib/db";
import { scanWebsite } from "@/lib/scanner";

export const runtime = "nodejs";

const payloadSchema = z.object({
  ids: z.array(z.number().int().positive()).max(25).optional(),
});

const activeScans = new Set<number>();

export async function POST(request: Request) {
  try {
    const payload = payloadSchema.parse(await request.json());
    const ids =
      payload.ids ??
      listBusinesses()
        .filter((business) => !business.sample && ["queued", "error"].includes(business.status))
        .map((business) => business.id)
        .slice(0, 25);
    const results: Array<{ id: number; status: "complete" | "error"; error?: string }> = [];

    for (const id of [...new Set(ids)]) {
      const business = getBusiness(id);
      if (!business || activeScans.has(id)) continue;
      activeScans.add(id);
      markScanning(id);
      try {
        const result = await scanWebsite(business.name, business.website);
        saveScanResult(id, result);
        results.push({ id, status: "complete" });
      } catch (error) {
        const message = error instanceof Error ? error.message : "The website could not be scanned.";
        markScanError(id, message);
        results.push({ id, status: "error", error: message });
      } finally {
        activeScans.delete(id);
      }
    }

    return Response.json({ results, businesses: listBusinesses() });
  } catch {
    return Response.json({ error: "Choose valid business records to scan." }, { status: 400 });
  }
}
