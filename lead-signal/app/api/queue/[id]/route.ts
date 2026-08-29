import { z } from "zod";

import { getBusiness, updateApproval } from "@/lib/db";

export const runtime = "nodejs";

const payloadSchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]),
  emailSubject: z.string().max(220).optional(),
  emailBody: z.string().max(10_000).optional(),
  emailRecipient: z.string().trim().max(320).optional(),
});

export async function PATCH(
  request: Request,
  context: RouteContext<"/api/queue/[id]">,
) {
  const { id: idValue } = await context.params;
  const id = Number(idValue);
  if (!Number.isInteger(id) || id <= 0 || !getBusiness(id)) {
    return Response.json({ error: "Business not found." }, { status: 404 });
  }
  try {
    const payload = payloadSchema.parse(await request.json());
    const email =
      payload.emailSubject !== undefined && payload.emailBody !== undefined
        ? { subject: payload.emailSubject, body: payload.emailBody, recipient: payload.emailRecipient }
        : undefined;
    return Response.json({ business: updateApproval(id, payload.status, email) });
  } catch {
    return Response.json({ error: "The draft update is invalid." }, { status: 400 });
  }
}
