import assert from "node:assert/strict";
import test from "node:test";

import { createEmailDraft } from "../../lib/email";
import { scoreEvidence } from "../../lib/scoring";
import type { ScanEvidence } from "../../lib/types";

function evidence(overrides: Partial<ScanEvidence> = {}): ScanEvidence {
  return {
    booking: { found: false, links: [] },
    contactForm: { found: true, count: 1, maxFields: 6 },
    hours: { found: true, text: "Mon–Fri 8 AM–5 PM", mentions24x7: false },
    reviews: { found: true, rating: 4.8, testimonialMentions: 4, snippets: ["Customer reviews"] },
    speed: { lighthouseScore: 88, loadTimeMs: 1_200, fcpMs: 700, lcpMs: 1_300, source: "lighthouse" },
    ctas: ["Call now", "Request service"],
    phoneCount: 5,
    emailCount: 1,
    pagesScanned: [{ title: "Home", url: "https://acme.example" }],
    evidence: [],
    ...overrides,
  };
}

test("selects AI receptionist for a phone-first site without booking", () => {
  const result = scoreEvidence(evidence());
  assert.equal(result.offer, "ai-receptionist");
  assert.ok(result.opportunityScore >= 80);
});

test("selects speed-to-lead for a long form and slow page", () => {
  const result = scoreEvidence(
    evidence({
      phoneCount: 0,
      hours: { found: true, text: "Open 24/7", mentions24x7: true },
      contactForm: { found: true, count: 2, maxFields: 9 },
      speed: { lighthouseScore: 42, loadTimeMs: 5_200, fcpMs: 2_100, lcpMs: 5_400, source: "lighthouse" },
      ctas: ["Contact us"],
    }),
  );
  assert.equal(result.offer, "speed-to-lead");
});

test("selects review automation when conversion paths are strong but proof is thin", () => {
  const result = scoreEvidence(
    evidence({
      booking: { found: true, links: ["Book now"] },
      contactForm: { found: false, count: 0, maxFields: 0 },
      hours: { found: true, text: "Open 24/7", mentions24x7: true },
      reviews: { found: false, rating: null, testimonialMentions: 0, snippets: [] },
      phoneCount: 1,
      ctas: ["Book now"],
    }),
  );
  assert.equal(result.offer, "review-automation");
});

test("email drafts cite the observed public-page evidence and safety boundary", () => {
  const draft = createEmailDraft("Acme Plumbing", "https://acme.example", "ai-receptionist", evidence());
  assert.match(draft.subject, /Acme Plumbing/);
  assert.match(draft.body, /couldn’t find an online booking path/);
  assert.match(draft.body, /no forms were submitted/i);
});
