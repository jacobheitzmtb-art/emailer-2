import { offerLabel } from "@/lib/scoring";
import type { OfferKey, ScanEvidence } from "@/lib/types";

function strongestGap(evidence: ScanEvidence, offer: OfferKey) {
  if (offer === "ai-receptionist") {
    if (!evidence.booking.found && evidence.phoneCount > 0) {
      return `your site leans on phone calls, but I couldn’t find an online booking path across the ${evidence.pagesScanned.length} public pages I checked`;
    }
    return evidence.hours.text
      ? `your published hours are “${evidence.hours.text.slice(0, 90)},” with no clear after-hours response path`
      : "I couldn’t find published hours or an after-hours response path";
  }
  if (offer === "speed-to-lead") {
    if (evidence.contactForm.found) {
      return `your contact flow asks for up to ${evidence.contactForm.maxFields} fields, but doesn’t show an immediate next step`;
    }
    return `the main conversion path takes about ${Math.round((evidence.speed.loadTimeMs ?? 0) / 100) / 10}s to load and doesn’t offer instant scheduling`;
  }
  if (!evidence.reviews.found) {
    return "I couldn’t find recent review or testimonial proof on the public pages I checked";
  }
  return `the site has only ${evidence.reviews.testimonialMentions} visible review/testimonial signal${evidence.reviews.testimonialMentions === 1 ? "" : "s"} supporting the main calls to action`;
}

export function createEmailDraft(name: string, website: string, offer: OfferKey, evidence: ScanEvidence) {
  const business = name.trim() || new URL(website).hostname.replace(/^www\./, "");
  const gap = strongestGap(evidence, offer);
  const pitch = {
    "ai-receptionist": "A lightweight AI receptionist could answer common questions, capture the job details, and offer the next step when the team can’t pick up.",
    "speed-to-lead": "A faster acknowledgement and qualification flow could get new inquiries to the right person while the prospect is still actively looking.",
    "review-automation": "A simple post-service review flow could create fresher proof and place it closer to the moments where prospects decide to call.",
  }[offer];

  return {
    subject: `A quick ${offerLabel(offer).toLowerCase()} idea for ${business}`,
    body: `Hi there,

I took a quick look at ${business}’s public website and noticed ${gap}.

${pitch}

I’m not suggesting a rebuild—just a focused way to close that gap. Would a short outline tailored to ${business} be useful?

Best,
[Your name]

P.S. I based this only on public pages from ${new URL(website).hostname}; no forms were submitted.`,
  };
}
