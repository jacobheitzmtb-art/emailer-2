export type OfferKey = "ai-receptionist" | "speed-to-lead" | "review-automation";
export type ScanStatus = "queued" | "scanning" | "complete" | "error";
export type QueueStatus = "pending" | "approved" | "rejected";

export interface EvidenceItem {
  label: string;
  detail: string;
  pageUrl: string;
  tone: "positive" | "gap" | "neutral";
}

export interface ScanEvidence {
  booking: {
    found: boolean;
    links: string[];
  };
  contactForm: {
    found: boolean;
    count: number;
    maxFields: number;
  };
  hours: {
    found: boolean;
    text: string | null;
    mentions24x7: boolean;
  };
  reviews: {
    found: boolean;
    rating: number | null;
    testimonialMentions: number;
    snippets: string[];
  };
  speed: {
    lighthouseScore: number | null;
    loadTimeMs: number | null;
    fcpMs: number | null;
    lcpMs: number | null;
    source: "lighthouse" | "navigation-timing";
  };
  ctas: string[];
  phoneCount: number;
  emailCount: number;
  pagesScanned: Array<{ title: string; url: string }>;
  evidence: EvidenceItem[];
}

export interface OfferScores {
  "ai-receptionist": number;
  "speed-to-lead": number;
  "review-automation": number;
}

export interface BusinessDTO {
  id: number;
  name: string;
  website: string;
  location: string;
  industry: string;
  status: ScanStatus;
  importedAt: string;
  scannedAt: string | null;
  error: string | null;
  offer: OfferKey | null;
  opportunityScore: number | null;
  performanceScore: number | null;
  loadTimeMs: number | null;
  evidence: ScanEvidence | null;
  scores: OfferScores | null;
  emailSubject: string | null;
  emailBody: string | null;
  emailRecipient: string | null;
  emailSentAt: string | null;
  emailSendError: string | null;
  queueStatus: QueueStatus | null;
  sample: boolean;
}

export interface ImportedBusiness {
  name: string;
  website: string;
  location: string;
  industry: string;
}
