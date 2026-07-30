/**
 * Establish and re-verify the benchmark's ground truth from public sources.
 *
 * For every case in `bench/cases.ts` — including the fabricated controls, whose
 * `expectedDoi: null` needs evidence just as much as a positive DOI does — this
 * asks Crossref with a FULL bibliographic query (title + authors + year + venue).
 * That is the strongest signal Crossref offers and what a human would type into a
 * search box. The printed table is the evidence the `expectedDoi` values were
 * pinned from.
 *
 * Probes are derived from `cases` rather than duplicated, so the two cannot drift.
 *
 * Run: bun bench/probe-ground-truth.ts
 */
import { cases } from "./cases.js";

const MAILTO = "support@acurio.ch";

function query(item: (typeof cases)[number]["item"]): string {
  const authors = (item.author ?? [])
    .map((a) => a.family)
    .filter(Boolean)
    .slice(0, 3);
  const year = item.issued?.["date-parts"]?.[0]?.[0];
  const container = Array.isArray(item["container-title"])
    ? item["container-title"][0]
    : item["container-title"];
  return [item.title, ...authors, year, container].filter(Boolean).join(" ");
}

for (const c of cases) {
  const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(
    query(c.item).slice(0, 500),
  )}&rows=4&mailto=${MAILTO}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const want = c.expectedDoi ? c.expectedDoi.join(" | ") : "(no record should exist)";
  console.log(`\n### ${c.label}\n    cited:    ${c.item.title}\n    expected: ${want}\n    why:      ${c.why}`);
  if (!res.ok) {
    console.log(`    HTTP ${res.status}`);
    continue;
  }
  const body: any = await res.json();
  for (const it of body.message?.items ?? []) {
    const yr = it.published?.["date-parts"]?.[0]?.[0] ?? it.issued?.["date-parts"]?.[0]?.[0];
    const auth =
      (it.author ?? []).map((a: any) => a.family).filter(Boolean).slice(0, 3).join("/") || "-";
    const hit = c.expectedDoi?.some((d) => d.toLowerCase() === String(it.DOI).toLowerCase());
    console.log(
      `  ${hit ? "->" : "  "} score=${String(Math.round(it.score ?? 0)).padStart(3)} ${String(yr).padStart(4)} ${String(it.type).padEnd(14)} ${auth.padEnd(24)} ${String(it.title?.[0] ?? "-").slice(0, 58)}  ${it.DOI}`,
    );
  }
  await new Promise((r) => setTimeout(r, 150));
}
