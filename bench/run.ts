/**
 * Before/after benchmark for the DOI-less match path, against live Crossref.
 *
 * Runs two variants over `bench/cases.ts`:
 *   old — v1.3.1 behaviour: title-only query (rows=3), pick max title Jaccard,
 *         reject below 0.30, verdict from title/author thresholds.
 *   new — the shipped code path (`quickCheck`).
 *
 * Reports, per variant: how often the correct record was identified, how often a
 * WRONG record was attached (the failure that shipped to users), and how the
 * fabricated controls were handled.
 *
 * Run: bun bench/run.ts            (both variants)
 *      bun bench/run.ts new        (one variant)
 */
import * as crossref from "../src/crossref.js";
import { quickCheck } from "../src/quick-check.js";
import { cases, type BenchCase } from "./cases.js";
import type { CslItemData } from "../src/types.js";

interface Outcome {
  status: string;
  doi?: string;
  matchedTitle?: string;
}

// ---------------------------------------------------------------------------
// v1.3.1 baseline, frozen.
//
// These are verbatim copies of the v1.3.1 helpers, NOT imports from `../src`.
// Importing the live implementation would let later refactors silently redefine
// what "old" means, and this comparison is quoted in the changelog — the baseline
// has to stay the shipped behaviour it claims to be.
// ---------------------------------------------------------------------------

function v131NormalizeTitle(t: string | undefined): string {
  if (!t) return "";
  return t
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function v131Jaccard(a: string, b: string): number {
  const setA = new Set(a.split(" ").filter(Boolean));
  const setB = new Set(b.split(" ").filter(Boolean));
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) if (setB.has(w)) intersection++;
  return intersection / (setA.size + setB.size - intersection);
}

function v131AuthorOverlap(
  sourceAuthors: { family?: string }[] | undefined,
  crossrefAuthors: { family?: string }[] | undefined,
): number {
  const src = (sourceAuthors ?? []).map((a) => (a.family ?? "").toLowerCase()).filter(Boolean);
  const cr = (crossrefAuthors ?? []).map((a) => (a.family ?? "").toLowerCase()).filter(Boolean);
  if (src.length === 0 && cr.length === 0) return 1;
  if (src.length === 0 || cr.length === 0) return 0;
  let matches = 0;
  for (const name of src) if (cr.includes(name)) matches++;
  return matches / Math.max(src.length, cr.length);
}

/** Faithful reimplementation of the v1.3.1 candidate selection and verdict. */
async function oldVariant(item: CslItemData): Promise<Outcome> {
  const srcTitle = v131NormalizeTitle(item.title);
  const srcYear = (item.issued?.["date-parts"]?.[0]?.[0] as number | undefined) ?? undefined;
  const candidates = await crossref.searchByTitle(item.title!, 3);
  let crWork: crossref.CrossrefWork | null = null;
  let bestSim = 0;
  for (const c of candidates) {
    const sim = v131Jaccard(srcTitle, v131NormalizeTitle(c.title?.[0]));
    if (sim > bestSim) {
      bestSim = sim;
      crWork = c;
    }
  }
  if (bestSim < 0.3) crWork = null;
  if (!crWork) return { status: "not_found" };

  const titleSim = v131Jaccard(srcTitle, v131NormalizeTitle(crWork.title?.[0]));
  const authOverlap = v131AuthorOverlap(item.author, crWork.author);
  // v1.3.1 read `published` only — no `issued` fallback.
  const crYear = crWork.published?.["date-parts"]?.[0]?.[0];
  const yearMatch = srcYear != null && crYear != null ? srcYear === crYear : true;
  const status =
    titleSim >= 0.7 && authOverlap >= 0.5 && yearMatch
      ? "verified"
      : titleSim >= 0.4 || authOverlap >= 0.3
        ? "partial_match"
        : "suspicious";
  return { status, doi: crWork.DOI, matchedTitle: crWork.title?.[0] };
}

async function newVariant(item: CslItemData): Promise<Outcome> {
  const res = await quickCheck([item]);
  const c = res.citations[0]!;
  return { status: c.status, doi: c.crossrefMatch?.doi, matchedTitle: c.crossrefMatch?.title };
}

type Grade = "correct" | "wrong-record" | "missed" | "false-confirm";

/**
 * Grade one outcome.
 *   correct       — right record (or correctly nothing), with an acceptable status
 *   wrong-record  — attached a record that is not the right one: the shipped bug
 *   false-confirm — claimed verified/partial for a work that has no record
 *   missed        — right record exists but was not found (conservative failure)
 */
function grade(c: BenchCase, o: Outcome): Grade {
  const attached = Boolean(o.doi);
  const confirmed = o.status === "verified" || o.status === "partial_match";
  if (c.expectedDoi === null) {
    // Attaching nothing is only correct if the STATUS is also acceptable. A
    // crashed run (`error:…`) attaches no DOI either, and grading that as a
    // correct rejection would flatter whichever variant fails hardest.
    if (!attached) return c.acceptable.includes(o.status) ? "correct" : "missed";
    return confirmed ? "false-confirm" : "wrong-record";
  }
  const want = c.expectedDoi.map((d) => d.toLowerCase());
  if (attached && want.includes(o.doi!.toLowerCase())) {
    return c.acceptable.includes(o.status) ? "correct" : "wrong-record";
  }
  // A wrong record is a wrong record regardless of the verdict attached to it:
  // `suspicious` on someone else's paper still puts that paper on the user's
  // screen. Grading it as `missed` understated the shipped failure.
  if (attached) return "wrong-record";
  return "missed";
}

const variants: Record<string, (i: CslItemData) => Promise<Outcome>> = {
  old: oldVariant,
  new: newVariant,
};
const requested = process.argv.slice(2).filter((a) => a in variants);
const toRun = requested.length > 0 ? requested : ["old", "new"];

const tally: Record<string, Record<Grade, number>> = {};

for (const name of toRun) {
  const run = variants[name]!;
  tally[name] = { correct: 0, "wrong-record": 0, missed: 0, "false-confirm": 0 };
  console.log(`\n${"=".repeat(96)}\nVARIANT: ${name}\n${"=".repeat(96)}`);
  for (const c of cases) {
    let o: Outcome;
    try {
      o = await run(c.item);
    } catch (e) {
      o = { status: `error:${e instanceof Error ? e.message : String(e)}` };
    }
    const g = grade(c, o);
    tally[name]![g]++;
    const mark = g === "correct" ? "OK  " : g === "missed" ? "miss" : "BAD ";
    console.log(
      `${mark} ${c.label.padEnd(36)} ${o.status.padEnd(14)} ${(o.doi ?? "-").padEnd(38)} ${(o.matchedTitle ?? "").slice(0, 44)}`,
    );
    // Stay well inside Crossref's polite-pool budget.
    await new Promise((r) => setTimeout(r, 150));
  }
}

console.log(`\n${"=".repeat(96)}\nSUMMARY (n=${cases.length})\n${"=".repeat(96)}`);
console.log("variant  correct  wrong-record  false-confirm  missed");
for (const name of toRun) {
  const t = tally[name]!;
  console.log(
    `${name.padEnd(8)} ${String(t.correct).padStart(7)} ${String(t["wrong-record"]).padStart(13)} ${String(t["false-confirm"]).padStart(14)} ${String(t.missed).padStart(7)}`,
  );
}
