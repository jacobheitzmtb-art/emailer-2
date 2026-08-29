import "server-only";

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import type {
  BusinessDTO,
  ImportedBusiness,
  OfferKey,
  OfferScores,
  QueueStatus,
  ScanEvidence,
} from "@/lib/types";

type DatabaseGlobal = typeof globalThis & { __leadSignalDb?: DatabaseSync };
type Row = Record<string, SQLInputValue>;

const databasePath = () => {
  const configuredPath = process.env.LEAD_SIGNAL_DB_PATH;
  if (configuredPath) return path.resolve(/* turbopackIgnore: true */ configuredPath);
  // Vercel functions mount deployed files read-only. `/tmp` is writable, but it
  // is intentionally only a short-lived demo fallback; production needs a
  // managed database through a serverless storage adapter.
  if (process.env.VERCEL) return path.join(os.tmpdir(), "lead-signal.db");
  return path.join(process.cwd(), ".data", "lead-signal.db");
};

function sampleEvidence(kind: OfferKey): ScanEvidence {
  const shared = {
    ctas: ["Call now", "Request service", "Get a free estimate"],
    emailCount: 1,
    pagesScanned: [
      { title: "Home", url: "https://sample.local/" },
      { title: "Contact", url: "https://sample.local/contact" },
      { title: "Services", url: "https://sample.local/services" },
    ],
  };
  if (kind === "ai-receptionist") {
    return {
      ...shared,
      booking: { found: false, links: [] },
      contactForm: { found: true, count: 1, maxFields: 6 },
      hours: { found: true, text: "Mon–Fri, 8:00 AM–5:00 PM", mentions24x7: false },
      reviews: { found: true, rating: 4.8, testimonialMentions: 3, snippets: ["Trusted by local homeowners"] },
      speed: { lighthouseScore: 82, loadTimeMs: 1_640, fcpMs: 920, lcpMs: 1_720, source: "lighthouse" },
      phoneCount: 7,
      evidence: [
        { label: "Phone-first journey", detail: "Phone number appears 7 times across scanned pages.", pageUrl: "https://sample.local/", tone: "positive" },
        { label: "No booking path", detail: "No booking or appointment link was found.", pageUrl: "https://sample.local/", tone: "gap" },
        { label: "Office hours", detail: "Published hours end at 5:00 PM.", pageUrl: "https://sample.local/contact", tone: "gap" },
        { label: "Long contact form", detail: "The contact form asks for 6 fields.", pageUrl: "https://sample.local/contact", tone: "neutral" },
      ],
    };
  }
  if (kind === "speed-to-lead") {
    return {
      ...shared,
      booking: { found: false, links: [] },
      contactForm: { found: true, count: 2, maxFields: 8 },
      hours: { found: true, text: "Mon–Thu, 8:00 AM–4:00 PM", mentions24x7: false },
      reviews: { found: true, rating: 4.7, testimonialMentions: 5, snippets: ["Patient stories"] },
      speed: { lighthouseScore: 54, loadTimeMs: 4_180, fcpMs: 2_100, lcpMs: 4_420, source: "lighthouse" },
      phoneCount: 2,
      evidence: [
        { label: "Lead form present", detail: "Two public inquiry forms were found.", pageUrl: "https://sample.local/contact", tone: "positive" },
        { label: "Eight-field form", detail: "The longest form asks for 8 fields before submission.", pageUrl: "https://sample.local/contact", tone: "gap" },
        { label: "Slow main content", detail: "Lighthouse measured a 4.4s Largest Contentful Paint.", pageUrl: "https://sample.local/", tone: "gap" },
      ],
    };
  }
  return {
    ...shared,
    booking: { found: true, links: ["Book service"] },
    contactForm: { found: true, count: 1, maxFields: 4 },
    hours: { found: true, text: "Open 24/7", mentions24x7: true },
    reviews: { found: false, rating: null, testimonialMentions: 0, snippets: [] },
    speed: { lighthouseScore: 91, loadTimeMs: 1_120, fcpMs: 680, lcpMs: 1_240, source: "lighthouse" },
    phoneCount: 3,
    evidence: [
      { label: "Booking is strong", detail: "Online service booking is available from the main navigation.", pageUrl: "https://sample.local/", tone: "positive" },
      { label: "No recent proof", detail: "No review or testimonial section was found.", pageUrl: "https://sample.local/", tone: "gap" },
      { label: "No rating shown", detail: "No star rating was visible on scanned pages.", pageUrl: "https://sample.local/", tone: "gap" },
    ],
  };
}

function seedSamples(db: DatabaseSync) {
  const count = Number((db.prepare("SELECT COUNT(*) AS count FROM businesses").get() as Row).count);
  if (count > 0 || process.env.LEAD_SIGNAL_SEED === "false") return;

  const samples = [
    {
      name: "Northstar Plumbing",
      website: "https://northstar-plumbing.example",
      location: "Austin, TX",
      industry: "Plumbing",
      offer: "ai-receptionist" as const,
      score: 91,
      queue: "pending" as const,
    },
    {
      name: "Lakeside Dental Studio",
      website: "https://lakeside-dental.example",
      location: "Madison, WI",
      industry: "Dentistry",
      offer: "speed-to-lead" as const,
      score: 86,
      queue: "pending" as const,
    },
    {
      name: "Summit HVAC",
      website: "https://summit-hvac.example",
      location: "Denver, CO",
      industry: "HVAC",
      offer: "review-automation" as const,
      score: 79,
      queue: "approved" as const,
    },
  ];

  const insertBusiness = db.prepare(`
    INSERT INTO businesses (
      name, website, location, industry, status, imported_at, scanned_at, offer,
      opportunity_score, performance_score, load_time_ms, evidence_json, score_json,
      email_subject, email_body, sample
    ) VALUES (?, ?, ?, ?, 'complete', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const insertQueue = db.prepare(
    "INSERT INTO approval_queue (business_id, status, created_at, updated_at) VALUES (?, ?, ?, ?)",
  );

  db.exec("BEGIN IMMEDIATE");
  try {
    for (const sample of samples) {
      const now = new Date().toISOString();
      const evidence = sampleEvidence(sample.offer);
      evidence.pagesScanned = evidence.pagesScanned.map((page) => ({
        ...page,
        url: page.url.replace("sample.local", new URL(sample.website).hostname),
      }));
      evidence.evidence = evidence.evidence.map((item) => ({
        ...item,
        pageUrl: item.pageUrl.replace("sample.local", new URL(sample.website).hostname),
      }));
      const scores = {
        "ai-receptionist": sample.offer === "ai-receptionist" ? sample.score : 58,
        "speed-to-lead": sample.offer === "speed-to-lead" ? sample.score : 63,
        "review-automation": sample.offer === "review-automation" ? sample.score : 55,
      };
      const subject = `A quick ${sample.offer.replaceAll("-", " ")} idea for ${sample.name}`;
      const body = `Hi there,\n\nI reviewed ${sample.name}’s public website and found a focused conversion opportunity.\n\nThis is a sample draft. Import and scan a real website to generate evidence-backed copy.\n\nBest,\n[Your name]`;
      const result = insertBusiness.run(
        sample.name,
        sample.website,
        sample.location,
        sample.industry,
        now,
        now,
        sample.offer,
        sample.score,
        evidence.speed.lighthouseScore,
        evidence.speed.loadTimeMs,
        JSON.stringify(evidence),
        JSON.stringify(scores),
        subject,
        body,
      );
      insertQueue.run(Number(result.lastInsertRowid), sample.queue, now, now);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function initializeDatabase(db: DatabaseSync) {
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS businesses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      website TEXT NOT NULL COLLATE NOCASE UNIQUE,
      location TEXT NOT NULL DEFAULT '',
      industry TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'scanning', 'complete', 'error')),
      imported_at TEXT NOT NULL,
      scanned_at TEXT,
      error TEXT,
      offer TEXT CHECK(offer IN ('ai-receptionist', 'speed-to-lead', 'review-automation')),
      opportunity_score INTEGER,
      performance_score INTEGER,
      load_time_ms INTEGER,
      evidence_json TEXT,
      score_json TEXT,
      email_subject TEXT,
      email_body TEXT,
      recipient_email TEXT,
      email_sent_at TEXT,
      email_send_error TEXT,
      sample INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS approval_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_id INTEGER NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS discovery_cache (
      cache_key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      cached_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_businesses_status ON businesses(status);
    CREATE INDEX IF NOT EXISTS idx_businesses_offer_score ON businesses(offer, opportunity_score DESC);
    CREATE INDEX IF NOT EXISTS idx_queue_status_updated ON approval_queue(status, updated_at DESC);
  `);
  const columns = db.prepare("PRAGMA table_info(businesses)").all() as Row[];
  const existingColumns = new Set(columns.map((column) => String(column.name)));
  for (const [name, definition] of [
    ["recipient_email", "TEXT"],
    ["email_sent_at", "TEXT"],
    ["email_send_error", "TEXT"],
  ] as const) {
    if (!existingColumns.has(name)) db.exec(`ALTER TABLE businesses ADD COLUMN ${name} ${definition}`);
  }
  db.exec("PRAGMA optimize");
  seedSamples(db);
}

export function getDatabase() {
  const globalStore = globalThis as DatabaseGlobal;
  if (!globalStore.__leadSignalDb) {
    const file = databasePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    globalStore.__leadSignalDb = new DatabaseSync(file);
    initializeDatabase(globalStore.__leadSignalDb);
  }
  return globalStore.__leadSignalDb;
}

function jsonValue<T>(value: SQLInputValue): T | null {
  if (typeof value !== "string" || !value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function toBusiness(row: Row): BusinessDTO {
  return {
    id: Number(row.id),
    name: String(row.name),
    website: String(row.website),
    location: String(row.location || ""),
    industry: String(row.industry || ""),
    status: row.status as BusinessDTO["status"],
    importedAt: String(row.imported_at),
    scannedAt: row.scanned_at ? String(row.scanned_at) : null,
    error: row.error ? String(row.error) : null,
    offer: row.offer ? (String(row.offer) as OfferKey) : null,
    opportunityScore: row.opportunity_score === null ? null : Number(row.opportunity_score),
    performanceScore: row.performance_score === null ? null : Number(row.performance_score),
    loadTimeMs: row.load_time_ms === null ? null : Number(row.load_time_ms),
    evidence: jsonValue<ScanEvidence>(row.evidence_json),
    scores: jsonValue<OfferScores>(row.score_json),
    emailSubject: row.email_subject ? String(row.email_subject) : null,
    emailBody: row.email_body ? String(row.email_body) : null,
    emailRecipient: row.recipient_email ? String(row.recipient_email) : null,
    emailSentAt: row.email_sent_at ? String(row.email_sent_at) : null,
    emailSendError: row.email_send_error ? String(row.email_send_error) : null,
    queueStatus: row.queue_status ? (String(row.queue_status) as QueueStatus) : null,
    sample: Boolean(row.sample),
  };
}

const selectBusinessSql = `
  SELECT b.*, q.status AS queue_status
  FROM businesses b
  LEFT JOIN approval_queue q ON q.business_id = b.id
`;

export function listBusinesses() {
  const rows = getDatabase()
    .prepare(`${selectBusinessSql}
      ORDER BY b.opportunity_score IS NULL, b.opportunity_score DESC, b.imported_at DESC
    `)
    .all() as Row[];
  return rows.map(toBusiness);
}

export function getBusiness(id: number) {
  const row = getDatabase().prepare(`${selectBusinessSql} WHERE b.id = ?`).get(id) as Row | undefined;
  return row ? toBusiness(row) : null;
}

export function importBusinesses(businesses: ImportedBusiness[]) {
  const db = getDatabase();
  const now = new Date().toISOString();
  const statement = db.prepare(`
    INSERT INTO businesses (name, website, location, industry, status, imported_at, sample)
    VALUES (?, ?, ?, ?, 'queued', ?, 0)
    ON CONFLICT(website) DO UPDATE SET
      name = excluded.name,
      location = excluded.location,
      industry = excluded.industry,
      status = 'queued',
      imported_at = excluded.imported_at,
      scanned_at = NULL,
      error = NULL,
      offer = NULL,
      opportunity_score = NULL,
      performance_score = NULL,
      load_time_ms = NULL,
      evidence_json = NULL,
      score_json = NULL,
      email_subject = NULL,
      email_body = NULL,
      sample = 0
    RETURNING id
  `);
  const ids: number[] = [];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const business of businesses) {
      const row = statement.get(
        business.name,
        business.website,
        business.location,
        business.industry,
        now,
      ) as Row;
      const id = Number(row.id);
      ids.push(id);
      db.prepare("DELETE FROM approval_queue WHERE business_id = ?").run(id);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return ids;
}

export function addDiscoveredBusinesses(businesses: ImportedBusiness[]) {
  const db = getDatabase();
  const now = new Date().toISOString();
  const statement = db.prepare(`
    INSERT INTO businesses (name, website, location, industry, status, imported_at, sample)
    VALUES (?, ?, ?, ?, 'queued', ?, 0)
    ON CONFLICT(website) DO NOTHING
    RETURNING id
  `);
  const ids: number[] = [];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const business of businesses) {
      const row = statement.get(
        business.name,
        business.website,
        business.location,
        business.industry,
        now,
      ) as Row | undefined;
      if (row) ids.push(Number(row.id));
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return ids;
}

export function getDiscoveryCache<T>(key: string, maxAgeMs: number) {
  const row = getDatabase()
    .prepare("SELECT value_json, cached_at FROM discovery_cache WHERE cache_key = ?")
    .get(key) as Row | undefined;
  if (!row) return null;
  const cachedAt = Date.parse(String(row.cached_at));
  if (!Number.isFinite(cachedAt) || Date.now() - cachedAt > maxAgeMs) return null;
  return jsonValue<T>(row.value_json);
}

export function setDiscoveryCache(key: string, value: unknown) {
  getDatabase().prepare(`
    INSERT INTO discovery_cache (cache_key, value_json, cached_at)
    VALUES (?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      value_json = excluded.value_json,
      cached_at = excluded.cached_at
  `).run(key, JSON.stringify(value), new Date().toISOString());
}

export function markScanning(id: number) {
  getDatabase()
    .prepare("UPDATE businesses SET status = 'scanning', error = NULL WHERE id = ?")
    .run(id);
}

export function markScanError(id: number, message: string) {
  getDatabase()
    .prepare("UPDATE businesses SET status = 'error', error = ?, scanned_at = ? WHERE id = ?")
    .run(message.slice(0, 500), new Date().toISOString(), id);
}

export function saveScanResult(
  id: number,
  result: {
    name: string;
    evidence: ScanEvidence;
    scores: OfferScores;
    offer: OfferKey;
    opportunityScore: number;
    emailSubject: string;
    emailBody: string;
  },
) {
  const db = getDatabase();
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      UPDATE businesses SET
        name = ?, status = 'complete', scanned_at = ?, error = NULL, offer = ?,
        opportunity_score = ?, performance_score = ?, load_time_ms = ?,
        evidence_json = ?, score_json = ?, email_subject = ?, email_body = ?
      WHERE id = ?
    `).run(
      result.name,
      now,
      result.offer,
      result.opportunityScore,
      result.evidence.speed.lighthouseScore,
      result.evidence.speed.loadTimeMs,
      JSON.stringify(result.evidence),
      JSON.stringify(result.scores),
      result.emailSubject,
      result.emailBody,
      id,
    );
    db.prepare(`
      INSERT INTO approval_queue (business_id, status, created_at, updated_at)
      VALUES (?, 'pending', ?, ?)
      ON CONFLICT(business_id) DO UPDATE SET status = 'pending', updated_at = excluded.updated_at
    `).run(id, now, now);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function updateApproval(
  id: number,
  status: QueueStatus,
  email?: { subject: string; body: string; recipient?: string },
) {
  const db = getDatabase();
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    if (email) {
      db.prepare("UPDATE businesses SET email_subject = ?, email_body = ? WHERE id = ?").run(
        email.subject.slice(0, 220),
        email.body.slice(0, 10_000),
        id,
      );
      if (email.recipient !== undefined) {
        db.prepare("UPDATE businesses SET recipient_email = ?, email_sent_at = NULL, email_send_error = NULL WHERE id = ?").run(
          email.recipient.trim().toLowerCase() || null,
          id,
        );
      }
    }
    db.prepare(`
      INSERT INTO approval_queue (business_id, status, created_at, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(business_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
    `).run(id, status, now, now);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return getBusiness(id);
}

export function markEmailSent(id: number) {
  getDatabase()
    .prepare("UPDATE businesses SET email_sent_at = ?, email_send_error = NULL WHERE id = ?")
    .run(new Date().toISOString(), id);
  return getBusiness(id);
}

export function markEmailSendError(id: number, message: string) {
  getDatabase()
    .prepare("UPDATE businesses SET email_send_error = ? WHERE id = ?")
    .run(message.slice(0, 500), id);
  return getBusiness(id);
}
