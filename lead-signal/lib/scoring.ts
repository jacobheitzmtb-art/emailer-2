import type { OfferKey, OfferScores, ScanEvidence } from "@/lib/types";

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

export function scoreEvidence(evidence: ScanEvidence): {
  scores: OfferScores;
  offer: OfferKey;
  opportunityScore: number;
} {
  const hasPhoneCta = evidence.phoneCount > 0 || evidence.ctas.some((cta) => /call|phone/i.test(cta));
  const slow = (evidence.speed.lighthouseScore ?? 100) < 65 || (evidence.speed.loadTimeMs ?? 0) > 3_000;
  const thinReviews = !evidence.reviews.found || evidence.reviews.testimonialMentions < 2;

  const aiReceptionist = clamp(
    16 +
      (!evidence.booking.found ? 28 : 0) +
      (hasPhoneCta ? 18 : 0) +
      (evidence.hours.found && !evidence.hours.mentions24x7 ? 16 : 0) +
      (!evidence.hours.found ? 10 : 0) +
      (evidence.contactForm.found ? 6 : 0) +
      (evidence.emailCount === 0 ? 5 : 0),
  );

  const speedToLead = clamp(
    14 +
      (evidence.contactForm.found ? 28 : 0) +
      (!evidence.booking.found ? 16 : 0) +
      (evidence.contactForm.maxFields >= 5 ? 12 : 0) +
      (slow ? 22 : 0) +
      (hasPhoneCta ? 6 : 0),
  );

  const reviewAutomation = clamp(
    14 +
      (thinReviews ? 30 : 0) +
      (evidence.reviews.rating === null ? 16 : 0) +
      (evidence.reviews.testimonialMentions === 0 ? 16 : 0) +
      (!evidence.ctas.some((cta) => /review|testimonial/i.test(cta)) ? 10 : 0) +
      (evidence.booking.found ? 6 : 0),
  );

  const scores: OfferScores = {
    "ai-receptionist": aiReceptionist,
    "speed-to-lead": speedToLead,
    "review-automation": reviewAutomation,
  };

  const offer = (Object.entries(scores) as Array<[OfferKey, number]>).sort((a, b) => b[1] - a[1])[0][0];
  return { scores, offer, opportunityScore: scores[offer] };
}

export function offerLabel(offer: OfferKey) {
  return {
    "ai-receptionist": "AI receptionist",
    "speed-to-lead": "Speed-to-lead",
    "review-automation": "Review automation",
  }[offer];
}
