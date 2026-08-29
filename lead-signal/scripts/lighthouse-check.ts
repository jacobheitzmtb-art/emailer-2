import { launch } from "chrome-launcher";
import lighthouse from "lighthouse";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const url = process.argv[2] || "http://127.0.0.1:3000";
const chromePath = chromium.executablePath();
const tempRoot = path.join(process.cwd(), ".cache", "lighthouse-temp");
fs.mkdirSync(tempRoot, { recursive: true });
process.env.TEMP = tempRoot;
process.env.TMP = tempRoot;

if (!fs.existsSync(chromePath)) {
  throw new Error("Chromium is not installed. Run npm run browser:install first.");
}

const chrome = await launch({
  chromePath,
  chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  logLevel: "silent",
});

let exitCode = 0;
try {
  const result = await lighthouse(url, {
    port: chrome.port,
    output: "json",
    logLevel: "silent",
    onlyCategories: ["performance"],
    formFactor: "desktop",
    screenEmulation: { disabled: true },
  });
  const score = Math.round((result?.lhr.categories.performance.score || 0) * 100);
  const fcp = Math.round(result?.lhr.audits["first-contentful-paint"]?.numericValue || 0);
  const lcp = Math.round(result?.lhr.audits["largest-contentful-paint"]?.numericValue || 0);
  const speedIndex = Math.round(result?.lhr.audits["speed-index"]?.numericValue || 0);
  const blocking = Math.round(result?.lhr.audits["total-blocking-time"]?.numericValue || 0);
  console.log(
    `Lighthouse performance: ${score}/100 (FCP ${fcp}ms, LCP ${lcp}ms, speed index ${speedIndex}ms, blocking ${blocking}ms)`,
  );
  if (!result || score <= 0 || lcp <= 0) exitCode = 1;
} finally {
  try {
    chrome.kill();
  } catch {
    // The audit is already complete; tolerate a Windows cleanup race.
  }
}

process.exit(exitCode);
