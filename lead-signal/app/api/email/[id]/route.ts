import { createHash } from "node:crypto";

import { z } from "zod";

import { getBusiness, markEmailSendError, markEmailSent } from "@/lib/db";

export const runtime = "nodejs";

function providerErrorMessage(payload: unknown) {
  if (typeof payload === "object" && payload && "message" in payload && typeof payload.message === "string") {
    return payload.message;
  }
  return "The email provider could not accept this draft.";
}

export async function POST(
  _request: Request,
  context: RouteContext<"/api/email/[id]">,
) {
  const { id: idValue } = await context.params;
  const id = Number(idValue);
  const business = Number.isInteger(id) && id > 0 ? getBusiness(id) : null;
  if (!business) return Response.json({ error: "Business not found." }, { status: 404 });
  if (business.queueStatus !== "approved") {
    return Response.json({ error: "Approve the draft before sending it." }, { status: 409 });
  }
  if (business.emailSentAt) {
    return Response.json({ error: "This approved draft has already been sent." }, { status: 409 });
  }
  if (!business.emailRecipient || !business.emailSubject || !business.emailBody) {
    return Response.json({ error: "Add a recipient, subject, and message before sending." }, { status: 400 });
  }
  if (!z.email().safeParse(business.emailRecipient).success) {
    return Response.json({ error: "Enter a valid recipient email address before sending." }, { status: 400 });
  }
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    return Response.json({ error: "Email sending is not configured. Add RESEND_API_KEY and EMAIL_FROM in Vercel." }, { status: 503 });
  }

  const requestKey = createHash("sha256")
    .update(`${id}\n${business.emailRecipient}\n${business.emailSubject}\n${business.emailBody}`)
    .digest("hex")
    .slice(0, 48);
  const payload = {
    from,
    to: [business.emailRecipient],
    subject: business.emailSubject,
    text: business.emailBody,
    ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
  };

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `lead-signal-${requestKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const providerPayload = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      const error = providerErrorMessage(providerPayload);
      markEmailSendError(id, error);
      return Response.json({ error }, { status: 502 });
    }
    return Response.json({ business: markEmailSent(id) });
  } catch {
    const error = "The email provider could not be reached. Your draft was not sent.";
    markEmailSendError(id, error);
    return Response.json({ error }, { status: 502 });
  }
}
