# Vercel and Git handoff

This ZIP is ready to be pushed to a Git repository or imported into Vercel as a Next.js project. It contains source code, the lockfile, `.env.example`, and no local user data, browser cache, build output, dependencies, or secrets.

## Push to Git

1. Extract the ZIP.
2. Create an empty repository on GitHub, GitLab, or Bitbucket.
3. In the extracted `lead-signal` directory, run:

   ```bash
   git init
   git add .
   git commit -m "Initial LeadSignal MVP"
   git branch -M main
   git remote add origin <your-repository-url>
   git push -u origin main
   ```

## Import into Vercel

1. Import the Git repository in Vercel.
2. Keep the detected framework as **Next.js**.
3. Select Node.js **22.x** or **24.x** in the project's Build and Deployment settings.
4. Deploy. Vercel installs dependencies from `package-lock.json` and runs `npm run build`.

## Important: Vercel demo storage and the full scanner

The app now uses Vercel's writable `/tmp` directory automatically, so the dashboard no longer fails with a read-only filesystem error. This is **demo-only storage**: Vercel can create a new function instance at any time, so leads, drafts, and approval state can disappear or differ between requests.

## Enable explicit email delivery

The queue supports one-at-a-time sending through [Resend](https://resend.com). In Vercel Project Settings → Environment Variables, add:

```text
RESEND_API_KEY=re_...
EMAIL_FROM=Your Name <you@your-verified-domain.com>
EMAIL_REPLY_TO=you@your-verified-domain.com
```

Resend requires an API key and a verified sending domain. A draft never sends automatically: enter the recipient, review the copy, select **Approve**, and then select **Send approved email**.

The local app remains the supported place to discover, scan, store evidence, and review drafts. Playwright and Lighthouse are also browser workloads that should run in a separate worker in a production serverless design.

To run the full workflow in production, replace SQLite with a managed database (a filesystem path alone is not enough on Vercel) and move scans to a queue plus dedicated browser worker. Keep the same public-page-only, robots-aware scan boundaries and do not add automated scraping of restricted directories.
