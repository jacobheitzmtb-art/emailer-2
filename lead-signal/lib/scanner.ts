import "server-only";

import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import robotsParser from "robots-parser";

import { createEmailDraft } from "@/lib/email";
import { assertPublicUrl, fetchPublicText } from "@/lib/public-url";
import { scoreEvidence } from "@/lib/scoring";
import type { EvidenceItem, ScanEvidence } from "@/lib/types";

const USER_AGENT = "LeadSignalScanner/0.1 (local public-page audit)";
const HIGH_INTENT = /book|schedule|appointment|contact|about|service|review|testimonial|hours|location|quote/i;

interface PageSnapshot {
  title: string;
  heading: string;
  url: string;
  text: string;
  links: Array<{ text: string; href: string }>;
  buttons: string[];
  forms: Array<{ fields: number; action: string; text: string }>;
  phones: string[];
  emails: string[];
  loadTimeMs: number | null;
}

function cleanText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

async function snapshotPage(page: Page): Promise<PageSnapshot> {
  const result = await page.evaluate(`(() => {
    const compact = (value) => (value || "").replace(/\\s+/g, " ").trim();
    const visibleText = (element) => compact(element.innerText || element.textContent);
    const navigation = performance.getEntriesByType("navigation")[0];
    return {
      title: compact(document.title),
      heading: compact(document.querySelector("h1")?.textContent),
      url: location.href,
      text: (document.body?.innerText || "")
        .split(/\\n+/)
        .map(compact)
        .filter(Boolean)
        .join("\\n")
        .slice(0, 80000),
      links: Array.from(document.querySelectorAll("a[href]"))
        .map((link) => ({ text: visibleText(link).slice(0, 120), href: link.href }))
        .filter((link) => link.href)
        .slice(0, 400),
      buttons: Array.from(document.querySelectorAll("button, [role='button'], input[type='submit']"))
        .map((button) => visibleText(button) || button.value || "")
        .filter(Boolean)
        .slice(0, 120),
      forms: Array.from(document.querySelectorAll("form")).map((form) => ({
        fields: form.querySelectorAll("input:not([type='hidden']), textarea, select").length,
        action: form.action,
        text: visibleText(form).slice(0, 500),
      })),
      phones: Array.from(document.querySelectorAll("a[href^='tel:']")).map((link) => link.href),
      emails: Array.from(document.querySelectorAll("a[href^='mailto:']")).map((link) => link.href),
      loadTimeMs: navigation?.duration ? Math.round(navigation.duration) : null,
    };
  })()`);
  return result as PageSnapshot;
}

async function createSafeContext() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: USER_AGENT,
    javaScriptEnabled: true,
    ignoreHTTPSErrors: false,
    viewport: { width: 1440, height: 900 },
  });
  const checkedHosts = new Map<string, boolean>();
  await context.route("**/*", async (route) => {
    const request = route.request();
    const requestUrl = request.url();
    if (requestUrl.startsWith("data:") || requestUrl.startsWith("blob:")) {
      await route.continue();
      return;
    }
    if (!["GET", "HEAD"].includes(request.method())) {
      await route.abort("blockedbyclient");
      return;
    }
    try {
      const parsed = new URL(requestUrl);
      if (!checkedHosts.has(parsed.hostname)) {
        await assertPublicUrl(requestUrl);
        checkedHosts.set(parsed.hostname, true);
      }
      await route.continue();
    } catch {
      await route.abort("blockedbyclient");
    }
  });
  return { browser, context };
}

async function robotsFor(url: URL) {
  const robotsUrl = new URL("/robots.txt", url).toString();
  try {
    const result = await fetchPublicText(robotsUrl, 256_000);
    const rules = robotsParser(robotsUrl, result.text);
    return (target: string) => rules.isAllowed(target, USER_AGENT) !== false;
  } catch {
    return () => true;
  }
}

function candidatePages(home: PageSnapshot, allowed: (url: string) => boolean) {
  const origin = new URL(home.url).origin;
  const unique = new Map<string, { url: string; weight: number }>();
  for (const link of home.links) {
    try {
      const url = new URL(link.href, home.url);
      url.hash = "";
      if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) continue;
      const signal = `${link.text} ${url.pathname}`;
      if (!HIGH_INTENT.test(signal) || !allowed(url.toString())) continue;
      const weight =
        (/book|schedule|appointment/i.test(signal) ? 6 : 0) +
        (/contact|quote/i.test(signal) ? 5 : 0) +
        (/review|testimonial/i.test(signal) ? 4 : 0) +
        (/service|about|hours|location/i.test(signal) ? 2 : 0);
      const key = url.toString().replace(/\/$/, "");
      if (!unique.has(key) || unique.get(key)!.weight < weight) unique.set(key, { url: url.toString(), weight });
    } catch {
      // Ignore malformed page links.
    }
  }
  return [...unique.values()].sort((a, b) => b.weight - a.weight).slice(0, 3).map(({ url }) => url);
}

function linesMatching(snapshots: PageSnapshot[], pattern: RegExp, max = 5) {
  const found: Array<{ text: string; url: string }> = [];
  for (const snapshot of snapshots) {
    for (const line of snapshot.text.split(/\n|(?<=[.!?])\s+/)) {
      const text = cleanText(line);
      if (text.length >= 5 && text.length <= 240 && pattern.test(text)) {
        found.push({ text, url: snapshot.url });
        if (found.length >= max) return found;
      }
      pattern.lastIndex = 0;
    }
  }
  return found;
}

function extractEvidence(snapshots: PageSnapshot[], lighthouse: ScanEvidence["speed"]): ScanEvidence {
  const allLinks = snapshots.flatMap((page) => page.links);
  const allButtons = snapshots.flatMap((page) => page.buttons);
  const formMap = new Map<string, PageSnapshot["forms"][number]>();
  for (const snapshot of snapshots) {
    for (const form of snapshot.forms) {
      if (form.fields === 0) continue;
      const key = `${form.action}|${form.fields}|${form.text.toLowerCase()}`;
      if (!formMap.has(key)) formMap.set(key, form);
    }
  }
  const allForms = [...formMap.values()];
  const homeOrigin = new URL(snapshots[0]?.url || "https://invalid.local").origin;
  const bookingPattern = /\b(?:book(?:ing)?|schedul(?:e|ing|er)|appointment|reservation|reserve)\b/i;
  const bookingLinkText = allLinks
    .filter((link) => {
      if (bookingPattern.test(link.text)) return true;
      try {
        const url = new URL(link.href);
        return url.origin === homeOrigin && bookingPattern.test(`${url.pathname} ${url.search}`);
      } catch {
        return false;
      }
    })
    .map((link) => `${link.text} ${link.href}`);
  const bookingLinks = [...bookingLinkText, ...allButtons.filter((value) => bookingPattern.test(value))]
    .map(cleanText)
    .filter(Boolean)
    .filter((value, index, values) => values.findIndex((item) => item.toLowerCase() === value.toLowerCase()) === index);
  const ctas = [...allLinks.map((link) => link.text), ...allButtons]
    .map(cleanText)
    .filter((value) => value.length >= 2 && value.length <= 80 && /call|book|schedule|contact|get (?:a )?quote|request|reserve|estimate|consult|start|review|testimonial/i.test(value))
    .filter((value, index, array) => array.findIndex((item) => item.toLowerCase() === value.toLowerCase()) === index)
    .slice(0, 12);

  const hoursLines = linesMatching(
    snapshots,
    /(?:\bhours?\b|\bmon(?:day)?\b|\btue(?:sday)?\b|\bwed(?:nesday)?\b|\bthu(?:rsday)?\b|\bfri(?:day)?\b|\bsat(?:urday)?\b|\bsun(?:day)?\b|\bopen\s+24\s*\/?\s*7\b)/i,
    3,
  );
  const reviewLines = linesMatching(snapshots, /review|testimonial|rated|stars?|what (?:our )?(?:clients|customers|patients) say/i, 10)
    .filter(({ text }) => text.length >= 12 && !/^(?:reviews?|testimonials?)$/i.test(text))
    .slice(0, 6);
  const combinedText = snapshots.map((snapshot) => snapshot.text).join(" ");
  const ratingMatch = combinedText.match(/\b([1-5](?:\.\d)?)\s*(?:\/\s*5|stars?|out of 5)\b/i);
  const testimonialMentions = snapshots.reduce(
    (total, snapshot) => total + (snapshot.text.match(/testimonial|customer stor(?:y|ies)|patient stor(?:y|ies)|client stor(?:y|ies)/gi)?.length || 0),
    0,
  );
  const visibleReviewMentions = Math.max(testimonialMentions, reviewLines.length, ratingMatch ? 1 : 0);
  const homeUrl = snapshots[0]?.url || "";
  const evidenceItems: EvidenceItem[] = [
    {
      label: bookingLinks.length ? "Booking path found" : "No booking path",
      detail: bookingLinks.length
        ? `Found ${Math.min(bookingLinks.length, 9)} booking or scheduling signal${bookingLinks.length === 1 ? "" : "s"}.`
        : "No booking, appointment, or scheduling link was found.",
      pageUrl: homeUrl,
      tone: bookingLinks.length ? "positive" : "gap",
    },
    {
      label: allForms.length ? "Contact form present" : "No contact form",
      detail: allForms.length
        ? `Found ${allForms.length} form${allForms.length === 1 ? "" : "s"}; the longest asks for ${Math.max(...allForms.map((form) => form.fields), 0)} fields.`
        : "No public contact or inquiry form was found.",
      pageUrl: snapshots.find((page) => page.forms.length)?.url || homeUrl,
      tone: allForms.length ? (Math.max(...allForms.map((form) => form.fields), 0) >= 6 ? "gap" : "positive") : "gap",
    },
    {
      label: hoursLines.length ? "Hours published" : "Hours not found",
      detail: hoursLines[0]?.text || "No clear business hours were visible on scanned pages.",
      pageUrl: hoursLines[0]?.url || homeUrl,
      tone: /24\/?7/i.test(hoursLines[0]?.text || "") ? "positive" : "neutral",
    },
    {
      label: reviewLines.length ? "Review proof visible" : "No review proof",
      detail: reviewLines[0]?.text || "No review, testimonial, star rating, or customer-story section was found.",
      pageUrl: reviewLines[0]?.url || homeUrl,
      tone: reviewLines.length ? "positive" : "gap",
    },
    {
      label: lighthouse.lighthouseScore === null ? "Navigation timing" : "Lighthouse performance",
      detail:
        lighthouse.lighthouseScore === null
          ? `The public home page loaded in about ${Math.round((lighthouse.loadTimeMs || 0) / 100) / 10}s in the scan browser.`
          : `Performance scored ${lighthouse.lighthouseScore}/100 with a ${Math.round((lighthouse.lcpMs || 0) / 100) / 10}s Largest Contentful Paint.`,
      pageUrl: homeUrl,
      tone: (lighthouse.lighthouseScore ?? 70) < 65 || (lighthouse.loadTimeMs ?? 0) > 3_000 ? "gap" : "positive",
    },
  ];

  return {
    booking: { found: bookingLinks.length > 0, links: bookingLinks.slice(0, 8) },
    contactForm: {
      found: allForms.length > 0,
      count: allForms.length,
      maxFields: Math.max(...allForms.map((form) => form.fields), 0),
    },
    hours: {
      found: hoursLines.length > 0,
      text: hoursLines[0]?.text || null,
      mentions24x7: hoursLines.some(({ text }) => /24\/?7|24 hours|around the clock/i.test(text)),
    },
    reviews: {
      found: reviewLines.length > 0 || ratingMatch !== null,
      rating: ratingMatch ? Number(ratingMatch[1]) : null,
      testimonialMentions: visibleReviewMentions,
      snippets: reviewLines.map(({ text }) => text),
    },
    speed: lighthouse,
    ctas,
    phoneCount: snapshots.reduce((sum, page) => sum + page.phones.length, 0),
    emailCount: snapshots.reduce((sum, page) => sum + page.emails.length, 0),
    pagesScanned: snapshots.map((page) => ({ title: page.title || page.heading || "Public page", url: page.url })),
    evidence: evidenceItems,
  };
}

async function measureWithLighthouse(url: string, fallbackMs: number | null): Promise<ScanEvidence["speed"]> {
  const fallback: ScanEvidence["speed"] = {
    lighthouseScore: null,
    loadTimeMs: fallbackMs,
    fcpMs: null,
    lcpMs: null,
    source: "navigation-timing",
  };
  if (process.env.LIGHTHOUSE_ENABLED === "false") return fallback;

  let chrome: { port: number; kill: () => void } | undefined;
  const tempRoot = path.join(process.cwd(), ".cache", "lighthouse-temp");
  const previousTemp = process.env.TEMP;
  const previousTmp = process.env.TMP;
  try {
    fs.mkdirSync(tempRoot, { recursive: true });
    process.env.TEMP = tempRoot;
    process.env.TMP = tempRoot;
    const executablePath = chromium.executablePath();
    if (!fs.existsSync(executablePath)) return fallback;
    const [{ default: lighthouse }, chromeLauncher] = await Promise.all([
      import("lighthouse"),
      import("chrome-launcher"),
    ]);
    const launchedChrome = await chromeLauncher.launch({
      chromePath: executablePath,
      chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
      logLevel: "silent",
    });
    chrome = launchedChrome;
    const result = await lighthouse(url, {
      port: launchedChrome.port,
      output: "json",
      logLevel: "silent",
      onlyCategories: ["performance"],
      formFactor: "desktop",
      screenEmulation: { disabled: true },
    });
    const score = result?.lhr.categories.performance.score;
    const audits = result?.lhr.audits;
    return {
      lighthouseScore: score === null || score === undefined ? null : Math.round(score * 100),
      loadTimeMs: Math.round(audits?.["speed-index"]?.numericValue || fallbackMs || 0) || null,
      fcpMs: Math.round(audits?.["first-contentful-paint"]?.numericValue || 0) || null,
      lcpMs: Math.round(audits?.["largest-contentful-paint"]?.numericValue || 0) || null,
      source: "lighthouse",
    };
  } catch {
    return fallback;
  } finally {
    try {
      chrome?.kill();
    } catch {
      // Chrome may already be closed after a failed audit.
    }
    if (previousTemp === undefined) delete process.env.TEMP;
    else process.env.TEMP = previousTemp;
    if (previousTmp === undefined) delete process.env.TMP;
    else process.env.TMP = previousTmp;
  }
}

async function visitPage(context: BrowserContext, url: string) {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.waitForTimeout(700);
    return await snapshotPage(page);
  } finally {
    await page.close();
  }
}

export async function scanWebsite(name: string, website: string) {
  const target = await assertPublicUrl(website);
  const allowed = await robotsFor(target);
  if (!allowed(target.toString())) {
    throw new Error("robots.txt does not allow this public page to be scanned.");
  }

  const { browser, context } = await createSafeContext();
  const snapshots: PageSnapshot[] = [];
  try {
    const home = await visitPage(context, target.toString());
    snapshots.push(home);
    const homeUrl = new URL(home.url);
    const homeAllowed = await robotsFor(homeUrl);
    for (const pageUrl of candidatePages(home, homeAllowed)) {
      try {
        snapshots.push(await visitPage(context, pageUrl));
      } catch {
        // A single inaccessible secondary page should not fail the whole lead.
      }
    }
  } finally {
    await context.close();
    await browser.close();
  }

  if (!snapshots.length) throw new Error("No public page content could be scanned.");
  const speed = await measureWithLighthouse(snapshots[0].url, snapshots[0].loadTimeMs);
  const evidence = extractEvidence(snapshots, speed);
  const scored = scoreEvidence(evidence);
  const draft = createEmailDraft(name, snapshots[0].url, scored.offer, evidence);
  return {
    name,
    evidence,
    ...scored,
    emailSubject: draft.subject,
    emailBody: draft.body,
  };
}
