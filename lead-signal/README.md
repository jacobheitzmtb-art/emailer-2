# LeadSignal

LeadSignal is a local-first MVP for scanning service-business websites and turning public-page evidence into a focused offer and a reviewable outreach draft.

## What it does

- Imports up to 100 businesses from a CSV with a `website` or `url` column.
- Finds service businesses by category and city/ZIP using OpenStreetMap, then imports only listings that publish an independent website.
- Uses Playwright to inspect the home page and up to three relevant same-origin public pages.
- Respects `robots.txt`, permits only HTTP(S), blocks private-network targets by default, and blocks non-GET/HEAD browser requests.
- Finds visible booking signals, contact forms, hours, reviews/testimonials, calls to action, phone/email links, and page-load timing.
- Runs Lighthouse performance audits when Chromium is installed.
- Scores AI receptionist, speed-to-lead, and review automation with deterministic local rules.
- Stores evidence, scores, and drafts in local SQLite.
- Provides a human approval queue with an optional, explicit Resend delivery step.

## Discover leads

Choose a service category, enter a city/state or ZIP code, choose a small result limit, and select **Find & scan**. LeadSignal uses Nominatim once to resolve the requested market and sends one bounded query to the public Overpass API. Results are cached locally, processed sequentially, and limited to 25 eligible websites. Newly discovered websites immediately enter the existing public-page scan, offer-ranking, and email-drafting flow.

Discovery requires internet access. Coverage varies because OpenStreetMap is community-maintained and many listings do not include a website. The app intentionally does not scrape Google Maps or import social-network and directory profile URLs as business websites.

## Run locally

Requires Node.js 22.13 or newer.

```bash
npm install
npm run browser:install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The app creates `.data/lead-signal.db` on first use and includes three clearly labeled sample leads. Download `public/sample-leads.csv` from the dashboard to see the accepted format.

## CSV format

```csv
name,website,location,industry
Acme Plumbing,https://example.com,Austin TX,Plumbing
```

`name`, `location`, and `industry` are optional. `website` (or `url`) is required.

## Verification

```bash
npm test
npm run test:scanner
npm run build
npm run test:e2e
npm run test:lighthouse -- http://localhost:3000
```

## Safety boundaries

- The scanner does not log in, bypass access controls, scrape restricted sources, submit forms, or follow off-site review links.
- Map discovery uses small, user-triggered OpenStreetMap searches. It identifies itself to the services, caches geocoding for 30 days and discovery results for 12 hours, serializes requests, and links to the required OpenStreetMap and Nominatim attribution/policy pages in the interface.
- Automated browser requests are limited to GET and HEAD. Private, loopback, link-local, and reserved network addresses are blocked unless the explicit test-only `ALLOW_LOCAL_SCAN=true` override is set.
- Imported URLs and API payloads are validated and capped.
- Emails are templates generated from observed evidence. They are sent only one at a time after a human adds a recipient, approves the draft, and selects **Send approved email**.
- Email delivery is disabled until `RESEND_API_KEY` and a verified `EMAIL_FROM` address are configured. No credentials are included.
