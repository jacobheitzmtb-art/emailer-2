"use client";

import {
  Activity,
  ArrowRight,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Clock3,
  ExternalLink,
  FileText,
  Inbox,
  LayoutDashboard,
  LoaderCircle,
  MailCheck,
  MapPin,
  Radar,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Upload,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DISCOVERY_CATEGORIES, type DiscoveryCategory } from "@/lib/osm";
import { offerLabel } from "@/lib/scoring";
import type { BusinessDTO, OfferKey, QueueStatus } from "@/lib/types";

type View = "pipeline" | "queue" | "activity";
type BusyState = "loading" | "importing" | "discovering" | "scanning" | "saving" | "sending" | null;
type DiscoveryFeedback = { tone: "empty" | "error"; message: string } | null;

const offerMeta: Record<OfferKey, { icon: LucideIcon; className: string; summary: string }> = {
  "ai-receptionist": {
    icon: Bot,
    className: "bg-violet-100 text-violet-800",
    summary: "Capture and qualify calls when the team cannot answer.",
  },
  "speed-to-lead": {
    icon: Zap,
    className: "bg-amber-100 text-amber-800",
    summary: "Respond to inquiries while prospects are still active.",
  },
  "review-automation": {
    icon: Star,
    className: "bg-emerald-100 text-emerald-800",
    summary: "Create fresher proof after each completed service.",
  },
};

const queueTone: Record<QueueStatus, string> = {
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  approved: "border-emerald-200 bg-emerald-50 text-emerald-800",
  rejected: "border-rose-200 bg-rose-50 text-rose-700",
};

async function responseJson<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Something went wrong.");
  return payload;
}

function formatDate(value: string | null) {
  if (!value) return "Not scanned";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function StatusBadge({ business }: { business: BusinessDTO }) {
  if (business.sample) return <Badge variant="outline" className="border-indigo-200 bg-indigo-50 text-indigo-700">Sample</Badge>;
  if (business.status === "complete") return <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">Scanned</Badge>;
  if (business.status === "error") return <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">Needs attention</Badge>;
  if (business.status === "scanning") return <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700"><LoaderCircle className="animate-spin" /> Scanning</Badge>;
  return <Badge variant="outline">Queued</Badge>;
}

function ScoreRing({ score }: { score: number | null }) {
  const value = score ?? 0;
  return (
    <div className="score-ring shrink-0" style={{ "--score": value } as React.CSSProperties}>
      <span>{score ?? "—"}</span>
    </div>
  );
}

export function Dashboard() {
  const [businesses, setBusinesses] = useState<BusinessDTO[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [view, setView] = useState<View>("pipeline");
  const [query, setQuery] = useState("");
  const [offerFilter, setOfferFilter] = useState<OfferKey | "all">("all");
  const [discoveryCategory, setDiscoveryCategory] = useState<DiscoveryCategory>("plumbing");
  const [discoveryLocation, setDiscoveryLocation] = useState("Austin, TX");
  const [discoveryLimit, setDiscoveryLimit] = useState(5);
  const [discoveryFeedback, setDiscoveryFeedback] = useState<DiscoveryFeedback>(null);
  const [busy, setBusy] = useState<BusyState>("loading");
  const [scanProgress, setScanProgress] = useState<{ current: number; total: number } | null>(null);
  const [notice, setNotice] = useState("Loading your local workspace…");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [emailRecipient, setEmailRecipient] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const loadBusinesses = useCallback(async () => {
    const payload = await responseJson<{ businesses: BusinessDTO[] }>(
      await fetch("/api/businesses", { cache: "no-store" }),
    );
    setBusinesses(payload.businesses);
    setSelectedId((current) => current ?? payload.businesses[0]?.id ?? null);
    return payload.businesses;
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/businesses", { cache: "no-store" })
      .then((response) => responseJson<{ businesses: BusinessDTO[] }>(response))
      .then((payload) => {
        if (!active) return;
        const first = payload.businesses[0] ?? null;
        setBusinesses(payload.businesses);
        setSelectedId(first?.id ?? null);
        setEmailSubject(first?.emailSubject || "");
        setEmailBody(first?.emailBody || "");
        setEmailRecipient(first?.emailRecipient || "");
        setNotice("Ready. Find local businesses or import your own URL list.");
      })
      .catch((error: Error) => {
        if (active) setNotice(error.message);
      })
      .finally(() => {
        if (active) setBusy(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const selected = businesses.find((business) => business.id === selectedId) ?? null;

  const selectBusiness = useCallback(
    (id: number) => {
      const business = businesses.find((item) => item.id === id);
      setSelectedId(id);
      setEmailSubject(business?.emailSubject || "");
      setEmailBody(business?.emailBody || "");
      setEmailRecipient(business?.emailRecipient || "");
    },
    [businesses],
  );

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return businesses.filter((business) => {
      const matchesQuery =
        !normalized ||
        [business.name, business.website, business.location, business.industry]
          .join(" ")
          .toLowerCase()
          .includes(normalized);
      return matchesQuery && (offerFilter === "all" || business.offer === offerFilter);
    });
  }, [businesses, offerFilter, query]);

  const queue = businesses.filter((business) => business.queueStatus);
  const complete = businesses.filter((business) => business.status === "complete");
  const pending = queue.filter((business) => business.queueStatus === "pending").length;
  const averageScore = complete.length
    ? Math.round(complete.reduce((sum, business) => sum + (business.opportunityScore || 0), 0) / complete.length)
    : 0;
  const medianLoad = (() => {
    const values = complete.map((business) => business.loadTimeMs).filter((value): value is number => value !== null).sort((a, b) => a - b);
    if (!values.length) return "—";
    return `${Math.round(values[Math.floor(values.length / 2)] / 100) / 10}s`;
  })();

  async function importCsv(file?: File) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setNotice("Choose a .csv file.");
      return;
    }
    setBusy("importing");
    setNotice(`Importing ${file.name}…`);
    try {
      const csv = await file.text();
      const payload = await responseJson<{ imported: number; ids: number[] }>(
        await fetch("/api/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ csv }),
        }),
      );
      const nextBusinesses = await loadBusinesses();
      const imported = nextBusinesses.find((business) => business.id === payload.ids[0]);
      setSelectedId(imported?.id ?? null);
      setEmailSubject(imported?.emailSubject || "");
      setEmailBody(imported?.emailBody || "");
      setEmailRecipient(imported?.emailRecipient || "");
      setNotice(`Imported ${payload.imported} business${payload.imported === 1 ? "" : "es"}. They are ready to scan.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The CSV could not be imported.");
    } finally {
      setBusy(null);
    }
  }

  async function scan(ids?: number[]) {
    const targets =
      ids ??
      businesses
        .filter((business) => !business.sample && ["queued", "error"].includes(business.status))
        .map((business) => business.id);
    if (!targets.length) {
      setNotice("There are no queued real websites to scan.");
      return;
    }
    setBusy("scanning");
    setScanProgress({ current: 0, total: targets.length });
    setBusinesses((current) =>
      current.map((business) => (targets.includes(business.id) ? { ...business, status: "scanning" } : business)),
    );
    setNotice(`Preparing ${targets.length} public website${targets.length === 1 ? "" : "s"}. Lighthouse can take 1–2 minutes per site.`);
    try {
      const results: Array<{ id: number; status: "complete" | "error"; error?: string }> = [];
      let latestBusinesses = businesses;
      for (let index = 0; index < targets.length; index += 1) {
        const id = targets[index];
        setScanProgress({ current: index + 1, total: targets.length });
        setNotice(`Analyzing website ${index + 1} of ${targets.length}: public pages, conversion evidence, and Lighthouse performance…`);
        const payload = await responseJson<{
          results: Array<{ id: number; status: "complete" | "error"; error?: string }>;
          businesses: BusinessDTO[];
        }>(
          await fetch("/api/scan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: [id] }),
          }),
        );
        results.push(...payload.results);
        const remaining = new Set(targets.slice(index + 1));
        latestBusinesses = payload.businesses.map((business) =>
          remaining.has(business.id) ? { ...business, status: "scanning" as const } : business,
        );
        setBusinesses(latestBusinesses);
        const selectedTarget = latestBusinesses.find((business) => business.id === targets[0]);
        if (selectedTarget) {
          setSelectedId(selectedTarget.id);
          setEmailSubject(selectedTarget.emailSubject || "");
          setEmailBody(selectedTarget.emailBody || "");
          setEmailRecipient(selectedTarget.emailRecipient || "");
        }
      }
      const failures = results.filter((result) => result.status === "error").length;
      setNotice(
        failures
          ? `Finished with ${failures} site${failures === 1 ? "" : "s"} needing attention. Open the row for details.`
          : `Scan complete. ${results.length} evidence-backed draft${results.length === 1 ? " is" : "s are"} ready.`,
      );
    } catch (error) {
      await loadBusinesses().catch(() => undefined);
      setNotice(error instanceof Error ? error.message : "The scan could not finish.");
    } finally {
      setScanProgress(null);
      setBusy(null);
    }
  }

  async function discoverLeads() {
    const location = discoveryLocation.trim();
    if (location.length < 2) {
      setNotice("Enter a city and state, metro area, or ZIP code.");
      setDiscoveryFeedback({ tone: "error", message: "Enter a city and state, metro area, or ZIP code." });
      return;
    }
    setBusy("discovering");
    setDiscoveryFeedback(null);
    setNotice(`Finding ${DISCOVERY_CATEGORIES.find((item) => item.id === discoveryCategory)?.label.toLowerCase()} near ${location}…`);
    try {
      const payload = await responseJson<{
        imported: number;
        duplicates: number;
        eligible: number;
        matched: number;
        location: string;
        cached: boolean;
        ids: number[];
      }>(
        await fetch("/api/discover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: discoveryCategory,
            location,
            limit: discoveryLimit,
          }),
        }),
      );

      if (!payload.ids.length) {
        const message = payload.eligible
          ? `The ${payload.eligible} eligible website${payload.eligible === 1 ? " is" : "s are"} already in your pipeline.`
          : payload.matched
            ? `OpenStreetMap found ${payload.matched} listing${payload.matched === 1 ? "" : "s"} near ${payload.location}, but none had an independent public website to scan.`
            : `OpenStreetMap has no mapped ${DISCOVERY_CATEGORIES.find((item) => item.id === discoveryCategory)?.label.toLowerCase()} near ${payload.location}. Try a nearby metro area, another category, or import a CSV of websites.`;
        setNotice(message);
        setDiscoveryFeedback({ tone: "empty", message });
        return;
      }

      const nextBusinesses = await loadBusinesses();
      const first = nextBusinesses.find((business) => business.id === payload.ids[0]);
      setSelectedId(first?.id ?? null);
      setEmailSubject(first?.emailSubject || "");
      setEmailBody(first?.emailBody || "");
      setEmailRecipient(first?.emailRecipient || "");
      setNotice(`Added ${payload.imported} new lead${payload.imported === 1 ? "" : "s"} from OpenStreetMap. Starting website analysis…`);
      await scan(payload.ids);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The map search could not finish.";
      setNotice(message);
      setDiscoveryFeedback({ tone: "error", message });
    } finally {
      setBusy(null);
    }
  }

  async function updateQueue(status: QueueStatus) {
    if (!selected) return;
    setBusy("saving");
    setNotice(status === "approved" ? "Approving the draft…" : status === "rejected" ? "Rejecting the draft…" : "Saving the draft…");
    try {
      const payload = await responseJson<{ business: BusinessDTO }>(
        await fetch(`/api/queue/${selected.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, emailSubject, emailBody, emailRecipient }),
        }),
      );
      setBusinesses((current) => current.map((business) => (business.id === payload.business.id ? payload.business : business)));
      setNotice(
        status === "approved"
          ? "Draft approved. It will only send when you select Send approved email."
          : status === "rejected"
            ? "Draft rejected. No email was sent."
            : "Draft saved.",
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The draft could not be updated.");
    } finally {
      setBusy(null);
    }
  }

  async function sendApprovedEmail() {
    if (!selected) return;
    setBusy("sending");
    setNotice("Saving the approved draft before sending…");
    try {
      const saved = await responseJson<{ business: BusinessDTO }>(
        await fetch(`/api/queue/${selected.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "approved", emailSubject, emailBody, emailRecipient }),
        }),
      );
      setBusinesses((current) => current.map((business) => (business.id === saved.business.id ? saved.business : business)));
      setNotice("Sending the approved email…");
      const sent = await responseJson<{ business: BusinessDTO }>(
        await fetch(`/api/email/${selected.id}`, { method: "POST" }),
      );
      setBusinesses((current) => current.map((business) => (business.id === sent.business.id ? sent.business : business)));
      setEmailRecipient(sent.business.emailRecipient || "");
      setNotice(`Email sent to ${sent.business.emailRecipient}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The email could not be sent.");
    } finally {
      setBusy(null);
    }
  }

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(`Subject: ${emailSubject}\n\n${emailBody}`);
      setNotice("Draft copied to your clipboard. Nothing was sent.");
    } catch {
      setNotice("Clipboard access was unavailable.");
    }
  }

  function openQueue() {
    if (!selected?.queueStatus && queue[0]) selectBusiness(queue[0].id);
    setView("queue");
  }

  const navItems: Array<{ id: View; label: string; icon: LucideIcon; count?: number }> = [
    { id: "pipeline", label: "Pipeline", icon: LayoutDashboard, count: businesses.length },
    { id: "queue", label: "Approval queue", icon: MailCheck, count: pending },
    { id: "activity", label: "Scan activity", icon: Activity },
  ];

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen max-w-[1540px]">
        <aside className="hidden w-64 shrink-0 border-r border-border/80 bg-sidebar px-5 py-6 lg:flex lg:flex-col">
          <div className="flex items-center gap-3 px-2">
            <div className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm"><Radar className="size-5" strokeWidth={2.2} /></div>
            <div><p className="font-semibold tracking-[-0.02em]">LeadSignal</p><p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground">Local scanner</p></div>
          </div>
          <nav className="mt-9 space-y-1" aria-label="Primary navigation">
            {navItems.map(({ id, label, icon: Icon, count }) => (
              <button key={id} className={`nav-item w-full ${view === id ? "nav-item-active" : ""}`} type="button" onClick={() => id === "queue" ? openQueue() : setView(id)}>
                <Icon /> {label} {count !== undefined && <span>{count}</span>}
              </button>
            ))}
          </nav>
          <div className="mt-auto rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-emerald-700"><ShieldCheck className="size-4" /> Local-only mode</div>
            <p className="text-xs leading-5 text-muted-foreground">GET requests to allowed public pages only. No forms submitted. Emails require explicit approval and send.</p>
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex min-h-[72px] items-center justify-between border-b border-border/80 bg-background/90 px-5 py-3 backdrop-blur sm:px-8">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-muted-foreground">
                {view === "pipeline" ? "Opportunity desk" : view === "queue" ? "Human review" : "Audit trail"}
              </p>
              <h1 className="text-lg font-semibold tracking-[-0.025em]">
                {view === "pipeline" ? "Service-business lead scanner" : view === "queue" ? "Email approval queue" : "Scan activity"}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" className="hidden sm:inline-flex" onClick={openQueue}><Inbox data-icon="inline-start" /> Queue {pending > 0 && <span className="rounded bg-amber-100 px-1.5 text-[11px] text-amber-800">{pending}</span>}</Button>
              <Button onClick={() => scan()} disabled={busy !== null}><Zap data-icon="inline-start" className={busy === "scanning" ? "animate-pulse" : ""} /> {busy === "scanning" ? `Scanning ${scanProgress?.current || 0}/${scanProgress?.total || 0}` : "Scan queued"}</Button>
            </div>
          </header>

          <div className="space-y-6 p-5 sm:p-8">
            {view === "pipeline" && (
              <>
                <section className="grid gap-4 xl:grid-cols-[1.55fr_1fr]" aria-labelledby="import-heading">
                  <Card className="hero-card border-0 text-white ring-0">
                    <CardContent className="grid gap-8 p-6 sm:grid-cols-[1fr_auto] sm:p-7">
                      <div className="max-w-xl">
                        <Badge className="mb-4 border-white/15 bg-white/10 text-white"><Sparkles /> Discovery + website evidence</Badge>
                        <h2 id="import-heading" className="max-w-lg text-2xl font-semibold tracking-[-0.035em] sm:text-[30px] sm:leading-9">Find local businesses, then sell the bot that fits.</h2>
                        <p className="mt-3 max-w-xl text-sm leading-6 text-indigo-100/80">Search a service category and market. LeadSignal finds listings with public websites, studies their conversion gaps, ranks all three offers, and drafts the best-fit pitch.</p>
                        <div className="mt-5 flex flex-wrap items-center gap-4">
                          <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold text-white underline decoration-indigo-300/50 underline-offset-4 hover:text-indigo-100" disabled={busy !== null} onClick={() => fileInput.current?.click()}><Upload className="size-3.5" /> Import CSV instead</button>
                          <a className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-100 underline decoration-indigo-300/50 underline-offset-4 hover:text-white" href="/sample-leads.csv" download><FileText className="size-3.5" /> Download sample</a>
                        </div>
                      </div>
                      <form className="min-w-0 rounded-2xl border border-white/15 bg-white/[0.09] p-4 sm:min-w-72" onSubmit={(event) => { event.preventDefault(); void discoverLeads(); }}>
                        <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><MapPin className="size-4" /> OpenStreetMap discovery</div>
                        <label className="block text-[11px] font-semibold text-indigo-100" htmlFor="discovery-category">Business type</label>
                        <select id="discovery-category" value={discoveryCategory} onChange={(event) => setDiscoveryCategory(event.target.value as DiscoveryCategory)} className="mt-1 h-9 w-full rounded-lg border border-white/15 bg-white px-3 text-xs font-medium text-indigo-950 outline-none focus:ring-2 focus:ring-white/50" disabled={busy !== null}>
                          {DISCOVERY_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
                        </select>
                        <label className="mt-3 block text-[11px] font-semibold text-indigo-100" htmlFor="discovery-location">Market</label>
                        <div className="relative mt-1"><MapPin className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-indigo-500" /><Input id="discovery-location" value={discoveryLocation} onChange={(event) => setDiscoveryLocation(event.target.value)} placeholder="Enter a city/state or ZIP" className="border-white/15 bg-white pl-8 text-indigo-950 placeholder:text-indigo-400" disabled={busy !== null} /></div>
                        <div className="mt-3 flex gap-2">
                          <label className="sr-only" htmlFor="discovery-limit">Maximum leads</label>
                          <select id="discovery-limit" value={discoveryLimit} onChange={(event) => setDiscoveryLimit(Number(event.target.value))} className="h-9 rounded-lg border border-white/15 bg-white px-2 text-xs font-medium text-indigo-950 outline-none focus:ring-2 focus:ring-white/50" disabled={busy !== null}>
                            {[5, 10, 15, 25].map((limit) => <option key={limit} value={limit}>Up to {limit}</option>)}
                          </select>
                          <Button type="submit" className="flex-1 bg-white text-indigo-950 hover:bg-indigo-50" disabled={busy !== null}>{busy === "discovering" || busy === "scanning" ? <LoaderCircle className="animate-spin" /> : <Building2 />} {busy === "discovering" ? "Finding…" : busy === "scanning" ? `Learning ${scanProgress?.current || 0}/${scanProgress?.total || 0}` : "Find & scan"}</Button>
                        </div>
                        {discoveryFeedback && <p role="status" className={`mt-3 rounded-lg border px-2.5 py-2 text-[11px] leading-4 ${discoveryFeedback.tone === "error" ? "border-rose-200/60 bg-rose-950/15 text-rose-100" : "border-amber-200/40 bg-amber-950/15 text-amber-100"}`}>{discoveryFeedback.message}</p>}
                        <p className="mt-3 text-[10px] leading-4 text-indigo-100/65">Small, on-demand searches only. Listings © <a className="underline hover:text-white" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>; geocoding follows the <a className="underline hover:text-white" href="https://operations.osmfoundation.org/policies/nominatim/" target="_blank" rel="noreferrer">Nominatim policy</a>.</p>
                      </form>
                      <input
                        ref={fileInput}
                        className="sr-only"
                        type="file"
                        accept=".csv,text/csv"
                        aria-label="Choose business website CSV"
                        onChange={(event) => {
                          void importCsv(event.currentTarget.files?.[0]);
                          event.currentTarget.value = "";
                        }}
                      />
                    </CardContent>
                  </Card>

                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { value: String(complete.length), label: "Leads scanned", icon: Search, tone: "text-indigo-600" },
                      { value: String(pending), label: "Ready to review", icon: MailCheck, tone: "text-emerald-600" },
                      { value: averageScore ? String(averageScore) : "—", label: "Avg. opportunity", icon: ArrowRight, tone: "text-amber-600" },
                      { value: medianLoad, label: "Median load time", icon: Clock3, tone: "text-sky-600" },
                    ].map(({ value, label, icon: Icon, tone }) => (
                      <Card key={label} className="gap-3 py-4">
                        <CardHeader className="flex-row items-center justify-between px-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><Icon className={`size-4 ${tone}`} /></CardHeader>
                        <CardContent className="px-4"><p className="text-2xl font-semibold tracking-[-0.04em]">{value}</p></CardContent>
                      </Card>
                    ))}
                  </div>
                </section>

                <section className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,.78fr)]">
                  <Card className="gap-0 py-0">
                    <CardHeader className="gap-3 border-b px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div><p className="font-semibold tracking-[-0.02em]">Opportunity pipeline</p><p className="mt-0.5 text-xs text-muted-foreground">Ranked by evidence, never by a black-box API</p></div>
                      <div className="flex gap-2">
                        <div className="relative"><Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} className="w-40 pl-8" placeholder="Search leads" aria-label="Search leads" /></div>
                        <label className="relative">
                          <select value={offerFilter} onChange={(event) => setOfferFilter(event.target.value as OfferKey | "all")} className="h-8 appearance-none rounded-lg border bg-background pl-2.5 pr-7 text-xs font-medium outline-none focus:ring-2 focus:ring-ring" aria-label="Filter by offer">
                            <option value="all">All offers</option>
                            <option value="ai-receptionist">AI receptionist</option>
                            <option value="speed-to-lead">Speed-to-lead</option>
                            <option value="review-automation">Review automation</option>
                          </select>
                          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2" />
                        </label>
                      </div>
                    </CardHeader>
                    <CardContent className="p-0">
                      {busy === "loading" ? (
                        <div className="grid min-h-64 place-items-center text-sm text-muted-foreground"><LoaderCircle className="mr-2 inline size-4 animate-spin" /> Loading local data…</div>
                      ) : filtered.length ? (
                        <div className="divide-y">
                          {filtered.map((business) => (
                            <button
                              type="button"
                              key={business.id}
                              onClick={() => selectBusiness(business.id)}
                              className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 text-left transition hover:bg-muted/45 ${selectedId === business.id ? "bg-indigo-50/55" : ""}`}
                            >
                              <ScoreRing score={business.opportunityScore} />
                              <span className="min-w-0">
                                <span className="flex flex-wrap items-center gap-2"><span className="truncate font-semibold tracking-[-0.015em]">{business.name}</span><StatusBadge business={business} /></span>
                                <span className="mt-1 block truncate text-xs text-muted-foreground">{business.location || business.industry || new URL(business.website).hostname}</span>
                              </span>
                              <span className="text-right">
                                <span className="block text-xs font-semibold text-indigo-700">{business.offer ? offerLabel(business.offer) : "Awaiting scan"}</span>
                                <span className="mt-1 block text-[11px] text-muted-foreground">{business.status === "complete" ? formatDate(business.scannedAt) : business.status}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="grid min-h-64 place-items-center px-6 text-center"><div><Search className="mx-auto mb-3 size-6 text-muted-foreground" /><p className="font-medium">No matching leads</p><p className="mt-1 text-xs text-muted-foreground">Clear the search or import another CSV.</p></div></div>
                      )}
                    </CardContent>
                  </Card>
                  <LeadDetail business={selected} onScan={(id) => scan([id])} onReview={openQueue} busy={busy} />
                </section>
              </>
            )}

            {view === "queue" && (
              <QueueView
                businesses={queue}
                selected={selected}
                onSelect={selectBusiness}
                emailSubject={emailSubject}
                emailBody={emailBody}
                emailRecipient={emailRecipient}
                setEmailSubject={setEmailSubject}
                setEmailBody={setEmailBody}
                setEmailRecipient={setEmailRecipient}
                onUpdate={updateQueue}
                onSend={sendApprovedEmail}
                onCopy={copyDraft}
                busy={busy}
              />
            )}

            {view === "activity" && <ActivityView businesses={businesses} onSelect={(id) => { selectBusiness(id); setView("pipeline"); }} />}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-xs text-muted-foreground" aria-live="polite">
              <span className="flex items-center gap-2">{busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5 text-emerald-600" />}{notice}</span>
              <span>Stored in local SQLite · no external account required</span>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function LeadDetail({
  business,
  onScan,
  onReview,
  busy,
}: {
  business: BusinessDTO | null;
  onScan: (id: number) => void;
  onReview: () => void;
  busy: BusyState;
}) {
  if (!business) {
    return <Card className="grid min-h-96 place-items-center"><div className="text-center text-sm text-muted-foreground"><Radar className="mx-auto mb-3 size-7" />Select a lead to inspect its evidence.</div></Card>;
  }
  if (business.status !== "complete" || !business.offer || !business.evidence || !business.scores) {
    return (
      <Card className="gap-0 py-0">
        <CardHeader className="border-b px-5 py-4"><p className="font-semibold">{business.name}</p><p className="text-xs text-muted-foreground">{business.website}</p></CardHeader>
        <CardContent className="grid min-h-80 place-items-center p-6 text-center">
          <div>
            {business.status === "scanning" ? <LoaderCircle className="mx-auto mb-4 size-8 animate-spin text-indigo-600" /> : business.status === "error" ? <X className="mx-auto mb-4 size-8 text-rose-600" /> : <Radar className="mx-auto mb-4 size-8 text-indigo-600" />}
            <p className="font-semibold">{business.status === "error" ? "Scan needs attention" : business.status === "scanning" ? "Scanning public pages" : "Ready to scan"}</p>
            <p className="mx-auto mt-2 max-w-xs text-xs leading-5 text-muted-foreground">{business.error || "The scan checks allowed public pages, visible conversion signals, and Lighthouse performance."}</p>
            {!business.sample && business.status !== "scanning" && <Button className="mt-5" onClick={() => onScan(business.id)} disabled={busy !== null}><RefreshCw /> {business.status === "error" ? "Retry scan" : "Scan website"}</Button>}
          </div>
        </CardContent>
      </Card>
    );
  }
  const meta = offerMeta[business.offer];
  const OfferIcon = meta.icon;
  return (
    <Card className="gap-0 py-0 xl:sticky xl:top-4 xl:self-start">
      <CardHeader className="border-b px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><p className="truncate font-semibold tracking-[-0.02em]">{business.name}</p><a href={business.website} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-1 truncate text-xs text-muted-foreground hover:text-foreground">{new URL(business.website).hostname}<ExternalLink className="size-3" /></a></div>
          <Badge variant="outline">{business.opportunityScore} / 100</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 p-5">
        <div className={`rounded-xl p-4 ${meta.className}`}>
          <div className="flex items-center gap-2 text-sm font-semibold"><OfferIcon className="size-4" /> {offerLabel(business.offer)}</div>
          <p className="mt-2 text-xs leading-5 opacity-80">{meta.summary}</p>
        </div>
        <div className="space-y-3">
          {(Object.entries(business.scores) as Array<[OfferKey, number]>).map(([offer, score]) => (
            <div key={offer}>
              <div className="mb-1.5 flex justify-between text-[11px]"><span className={offer === business.offer ? "font-semibold text-foreground" : "text-muted-foreground"}>{offerLabel(offer)}</span><span className="font-semibold tabular-nums">{score}</span></div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${offer === business.offer ? "bg-indigo-600" : "bg-slate-300"}`} style={{ width: `${score}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="space-y-2.5">
          {business.evidence.evidence.slice(0, 5).map((item) => (
            <div key={`${item.label}-${item.pageUrl}`} className="flex items-start gap-2.5 text-xs">
              <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full ${item.tone === "positive" ? "bg-emerald-100 text-emerald-700" : item.tone === "gap" ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}><Check className="size-2.5" /></span>
              <span><span className="font-semibold">{item.label}.</span> <span className="leading-5 text-muted-foreground">{item.detail}</span></span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-muted/60 p-2"><p className="text-sm font-semibold">{business.evidence.pagesScanned.length}</p><p className="text-[10px] text-muted-foreground">pages</p></div>
          <div className="rounded-lg bg-muted/60 p-2"><p className="text-sm font-semibold">{business.evidence.ctas.length}</p><p className="text-[10px] text-muted-foreground">CTAs</p></div>
          <div className="rounded-lg bg-muted/60 p-2"><p className="text-sm font-semibold">{business.performanceScore ?? "—"}</p><p className="text-[10px] text-muted-foreground">speed</p></div>
        </div>
        <Button className="w-full" variant="outline" onClick={onReview}>Review personalized draft <ArrowRight /></Button>
      </CardContent>
    </Card>
  );
}

function QueueView({
  businesses,
  selected,
  onSelect,
  emailSubject,
  emailBody,
  emailRecipient,
  setEmailSubject,
  setEmailBody,
  setEmailRecipient,
  onUpdate,
  onSend,
  onCopy,
  busy,
}: {
  businesses: BusinessDTO[];
  selected: BusinessDTO | null;
  onSelect: (id: number) => void;
  emailSubject: string;
  emailBody: string;
  emailRecipient: string;
  setEmailSubject: (value: string) => void;
  setEmailBody: (value: string) => void;
  setEmailRecipient: (value: string) => void;
  onUpdate: (status: QueueStatus) => void;
  onSend: () => void;
  onCopy: () => void;
  busy: BusyState;
}) {
  const draft = selected?.queueStatus ? selected : businesses[0] || null;
  return (
    <>
      <Card className="border-amber-200 bg-amber-50/70 py-0">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 size-5 text-amber-700" /><div><p className="text-sm font-semibold text-amber-950">Human review required</p><p className="mt-0.5 text-xs text-amber-800/80">Nothing is sent during a scan. Review the draft, add a recipient, approve it, then explicitly send it.</p></div></div>
          <Badge variant="outline" className="border-amber-300 bg-white text-amber-800">One-at-a-time sending</Badge>
        </CardContent>
      </Card>
      <section className="grid gap-4 xl:grid-cols-[minmax(280px,.72fr)_minmax(0,1.5fr)]">
        <Card className="gap-0 py-0">
          <CardHeader className="border-b px-5 py-4"><p className="font-semibold">Drafts</p><p className="text-xs text-muted-foreground">{businesses.length} generated locally</p></CardHeader>
          <CardContent className="p-0">
            {businesses.length ? businesses.map((business) => (
              <button key={business.id} type="button" onClick={() => onSelect(business.id)} className={`flex w-full items-center gap-3 border-b px-4 py-4 text-left last:border-0 hover:bg-muted/50 ${draft?.id === business.id ? "bg-indigo-50/60" : ""}`}>
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-indigo-100 text-indigo-700"><MailCheck className="size-4" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{business.name}</span><span className="mt-1 block truncate text-[11px] text-muted-foreground">{business.offer ? offerLabel(business.offer) : "Draft"}</span></span>
                {business.queueStatus && <Badge variant="outline" className={queueTone[business.queueStatus]}>{business.queueStatus}</Badge>}
              </button>
            )) : <div className="grid min-h-64 place-items-center p-6 text-center"><div><Inbox className="mx-auto mb-3 size-7 text-muted-foreground" /><p className="font-medium">No drafts yet</p><p className="mt-1 text-xs text-muted-foreground">Scan a real website to create one.</p></div></div>}
          </CardContent>
        </Card>

        <Card className="gap-0 py-0">
          {draft ? (
            <>
              <CardHeader className="border-b px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="font-semibold">Personalized email draft</p><p className="mt-0.5 text-xs text-muted-foreground">Edit, approve, then explicitly send through your configured email provider.</p></div>
                  {draft.queueStatus && <Badge variant="outline" className={queueTone[draft.queueStatus]}>{draft.queueStatus}</Badge>}
                </div>
              </CardHeader>
              <CardContent className="space-y-4 p-5">
                <div><label htmlFor="draft-recipient" className="mb-1.5 block text-xs font-semibold">Recipient</label><Input id="draft-recipient" type="email" inputMode="email" placeholder="owner@business.com" value={emailRecipient} onChange={(event) => setEmailRecipient(event.target.value)} /></div>
                <div><label htmlFor="draft-subject" className="mb-1.5 block text-xs font-semibold">Subject</label><Input id="draft-subject" value={emailSubject} onChange={(event) => setEmailSubject(event.target.value)} /></div>
                <div><label htmlFor="draft-body" className="mb-1.5 block text-xs font-semibold">Body</label><textarea id="draft-body" value={emailBody} onChange={(event) => setEmailBody(event.target.value)} className="min-h-80 w-full resize-y rounded-xl border bg-background px-3 py-3 text-sm leading-6 outline-none focus:border-ring focus:ring-2 focus:ring-ring/30" /></div>
                {draft.emailSentAt && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">Sent to {draft.emailRecipient} on {formatDate(draft.emailSentAt)}.</p>}
                {draft.emailSendError && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">Last send attempt: {draft.emailSendError}</p>}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                  <Button variant="outline" onClick={onCopy}><Clipboard /> Copy</Button>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="destructive" onClick={() => onUpdate("rejected")} disabled={busy !== null}><X /> Reject</Button>
                    <Button variant="outline" onClick={() => onUpdate("pending")} disabled={busy !== null}>Save draft</Button>
                    <Button variant="outline" onClick={() => onUpdate("approved")} disabled={busy !== null}><Check /> Approve</Button>
                    <Button onClick={onSend} disabled={busy !== null || Boolean(draft.emailSentAt)}><Send /> {busy === "sending" ? "Sending…" : draft.emailSentAt ? "Sent" : "Send approved email"}</Button>
                  </div>
                </div>
              </CardContent>
            </>
          ) : <CardContent className="grid min-h-96 place-items-center text-sm text-muted-foreground">Select a draft to review.</CardContent>}
        </Card>
      </section>
    </>
  );
}

function ActivityView({ businesses, onSelect }: { businesses: BusinessDTO[]; onSelect: (id: number) => void }) {
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b px-5 py-4"><p className="font-semibold">Recent scan activity</p><p className="text-xs text-muted-foreground">Local import and scan state for every business</p></CardHeader>
      <CardContent className="p-0">
        <div className="divide-y">
          {businesses.map((business) => (
            <button key={business.id} type="button" onClick={() => onSelect(business.id)} className="grid w-full gap-3 px-5 py-4 text-left hover:bg-muted/50 sm:grid-cols-[1fr_auto_auto] sm:items-center">
              <span><span className="block text-sm font-semibold">{business.name}</span><span className="mt-1 block text-xs text-muted-foreground">{business.website}</span></span>
              <StatusBadge business={business} />
              <span className="text-xs text-muted-foreground">{formatDate(business.scannedAt || business.importedAt)}</span>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
