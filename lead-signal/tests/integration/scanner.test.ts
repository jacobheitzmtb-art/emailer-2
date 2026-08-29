import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { scanWebsite } from "../../lib/scanner";

test("scans only GET-accessible fixture pages and produces evidence", { timeout: 60_000 }, async () => {
  const methods: string[] = [];
  const server = http.createServer((request, response) => {
    methods.push(request.method || "");
    response.setHeader("Content-Type", request.url === "/robots.txt" ? "text/plain" : "text/html");
    if (request.url === "/robots.txt") {
      response.end("User-agent: *\nAllow: /");
      return;
    }
    if (request.url === "/contact") {
      response.end(`<!doctype html><title>Contact</title><h1>Contact Fixture Plumbing</h1>
        <form action="/do-not-submit" method="post">
          <input name="name"><input name="email"><input name="phone">
          <input name="address"><select name="service"><option>Repair</option></select>
          <textarea name="message"></textarea><button type="submit">Request service</button>
        </form>`);
      return;
    }
    if (request.url === "/reviews") {
      response.end("<!doctype html><title>Reviews</title><h1>Customer testimonials</h1><p>Rated 4.8 stars by local homeowners.</p>");
      return;
    }
    response.end(`<!doctype html><title>Fixture Plumbing</title><h1>Fixture Plumbing</h1>
      <p>Water heater installations include a one-month warranty.</p>
      <p>Hours: Monday–Friday, 8 AM–5 PM</p>
      <a href="tel:+15551234567">Call now</a>
      <a href="mailto:hello@example.test">Email us</a>
      <a href="https://facebook.com/fixture-plumbing">Follow on Facebook</a>
      <a href="/contact">Request a quote</a>
      <a href="/reviews">Customer reviews</a>`);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");

  try {
    const result = await scanWebsite("Fixture Plumbing", `http://127.0.0.1:${address.port}`);
    assert.equal(result.offer, "ai-receptionist");
    assert.equal(result.evidence.booking.found, false);
    assert.equal(result.evidence.contactForm.maxFields, 6);
    assert.match(result.evidence.hours.text || "", /^Hours:/);
    assert.ok(result.evidence.reviews.testimonialMentions >= 1);
    assert.ok(result.evidence.pagesScanned.length >= 3);
    assert.ok(result.emailBody.includes("no forms were submitted"));
    assert.ok(methods.every((method) => method === "GET"));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
