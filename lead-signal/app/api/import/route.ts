import { z } from "zod";

import { parseBusinessCsv } from "@/lib/csv";
import { importBusinesses } from "@/lib/db";

export const runtime = "nodejs";

const payloadSchema = z.object({
  csv: z.string().min(1).max(100_000),
});

export async function POST(request: Request) {
  try {
    if (!request.headers.get("content-type")?.includes("application/json")) {
      return Response.json({ error: "Send the CSV as JSON." }, { status: 415 });
    }
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 120_000) {
      return Response.json({ error: "The import is too large." }, { status: 413 });
    }
    const { csv } = payloadSchema.parse(await request.json());
    const businesses = parseBusinessCsv(csv);
    const ids = importBusinesses(businesses);
    return Response.json({ imported: ids.length, ids }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The CSV could not be imported.";
    return Response.json({ error: message }, { status: 400 });
  }
}
