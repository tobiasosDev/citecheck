/**
 * Establish ground truth for the benchmark from public sources.
 *
 * For each DOI-less reference taken from real quick-check telemetry, ask
 * Crossref with a FULL bibliographic query (title + authors + year + venue).
 * That is the strongest signal Crossref offers, and it is what a human would
 * type into a search box. The printed table is the evidence used to pin the
 * `expectedDoi` values in `cases.ts` — nothing is assumed.
 *
 * Run: bun bench/probe-ground-truth.ts
 */
const MAILTO = "support@acurio.ch";

interface Probe {
  label: string;
  title: string;
  authors: string[];
  year?: number;
  venue?: string;
}

// Verbatim from PostHog `quick_check_server_completed` / `low_yield_diagnostics`
// input_text (2026-07-27 .. 2026-07-29). Only the DOI-less entries — the ones
// that actually go through the fuzzy matcher.
const probes: Probe[] = [
  { label: "hiller-2006", title: "Grundsätze der Humankapitaltheorie", authors: ["Hiller"], year: 2006, venue: "WiSt Wirtschaftswissenschaftliches Studium" },
  { label: "becker-1993", title: "Human Capital: A Theoretical and Empirical Analysis, with Special Reference to Education", authors: ["Becker"], year: 1993 },
  { label: "wooldridge-2016", title: "Introductory Econometrics: A Modern Approach", authors: ["Wooldridge"], year: 2016 },
  { label: "mccombs-1972", title: "The Agenda-Setting Function of Mass Media", authors: ["McCombs", "Shaw"], year: 1972 },
  { label: "watson-1988", title: "Development and Validation of Brief Measures of Positive and Negative Affect: The PANAS Scales", authors: ["Watson", "Anna", "Tellegen"], year: 1988 },
  { label: "petty-1986", title: "Communication and Persuasion: Central and Peripheral Routes to Attitude Change", authors: ["Petty", "Cacioppo"], year: 1986 },
  { label: "fredricks-2004", title: "School Engagement: Potential of the Concept, State of the Evidence", authors: ["Fredricks", "Blumenfeld", "Paris"], year: 2004, venue: "Review of Educational Research" },
  { label: "cohen-1988", title: "Statistical power analysis for the behavioral sciences", authors: ["Cohen"], year: 1988 },
  { label: "mayer-2002", title: "Multimedia Learning", authors: ["Mayer"], year: 2002, venue: "The Psychology of Learning and Motivation" },
  { label: "ito-nd", title: "Negative Information Weighs More Heavily on the Brain: The Negativity Bias in Evaluative Categorizations", authors: ["Ito", "Larsen", "Smith", "Cacioppo"] },
  { label: "gurr-2021", title: "Examining Avoidance of Ongoing Political Issues in the News: A Longitudinal Study of the Impact of Audience Issue Fatigue", authors: ["Gurr", "Metag"], year: 2021 },
  { label: "brown-2015", title: "Confirmatory factor analysis for applied research", authors: ["Brown"], year: 2015 },
  { label: "field-2024", title: "DISCOVERING STATISTICS USING BM SPSS STATISTICS", authors: ["Field"], year: 2024 },
  { label: "bortz-1999", title: "Statistik für Sozialwissenschaftler", authors: ["Bortz"], year: 1999 },
  { label: "blanz-2021", title: "Forschungsmethoden und Statistik für die soziale Arbeit: Grundlagen und Anwendungen", authors: ["Blanz"], year: 2021 },
  { label: "dorer-2022", title: "ESS Round 11 Translation Guidelines", authors: ["Dorer"], year: 2022 },
  { label: "alon-2025", title: "Media Modalities and the Spread of Fake News: Diagnosticity and Involvement Effects", authors: ["Alon", "Rahimi", "Tahar"], year: 2025 },
];

function query(p: Probe): string {
  return [p.title, ...p.authors, p.year, p.venue].filter(Boolean).join(" ");
}

for (const p of probes) {
  const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(
    query(p).slice(0, 500),
  )}&rows=4&mailto=${MAILTO}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    console.log(`\n### ${p.label}: HTTP ${res.status}`);
    continue;
  }
  const body: any = await res.json();
  const items = body.message?.items ?? [];
  console.log(`\n### ${p.label} — "${p.title.slice(0, 55)}" (${p.authors.join("/")}, ${p.year ?? "n.d."})`);
  for (const c of items) {
    const yr = c.published?.["date-parts"]?.[0]?.[0] ?? c.issued?.["date-parts"]?.[0]?.[0];
    const auth = (c.author ?? []).map((a: any) => a.family).filter(Boolean).slice(0, 3).join("/") || "-";
    console.log(
      `  score=${String(Math.round(c.score ?? 0)).padStart(3)} ${String(yr).padStart(4)} ${c.type?.padEnd(14)} ${auth.padEnd(24)} ${String(c.title?.[0] ?? "-").slice(0, 62)}  ${c.DOI}`,
    );
  }
  await new Promise((r) => setTimeout(r, 120));
}
