# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.0] - 2026-07-30

Fixes the fuzzy (no-DOI) match path, which could confidently attach a completely
unrelated Crossref record to a reference.

- **Query Crossref with the whole citation, not just its title.** The candidate
  search now sends title + authors + year + venue via `searchByBibliographic`
  (8 rows, previously title-only via `searchByTitle`, 3 rows). Crossref's own
  relevance ranking is good but was being starved of metadata: a title-only query
  for `"Grundsätze der Humankapitaltheorie"` does not return Hiller's actual 2006
  article in its top results, while the full query returns it at rank 1.
- **Rank candidates on title, authors and year together** (new `match-score.ts`),
  instead of maximising title Jaccard alone. Title alone cannot identify a work:
  the old ranking answered `Grundsätze der Humankapitaltheorie` (Hiller, 2006)
  with `Die Grundsätze der Schafzüchtung` (Janke, 1867) as a `partial_match`,
  because the German function words "grundsätze"/"der" carried the similarity.
- **Discount function words** in title comparison, and recognise one-sided
  containment so Crossref's shortened book titles ("Human Capital" for Becker's
  full title) match — gated on at least two shared identifying tokens.
- **Match family names on whole-word containment**, so a record listing
  "Toder Alon" matches a citation saying "Alon".
- **Treat a small year gap as noise, a large one as evidence.** Editions and
  reissues (±2 years, or a missing year) no longer block confirmation; a
  century-sized gap now counts against a candidate.
- **Refuse to attach a record that contradicts the citation.** A candidate is
  dropped — the reference reports `not_found` — when it disagrees on two axes,
  when both author lists are populated and share nobody, or when nothing but the
  title supports it. Callers can then fall back to an ISBN/library lookup for
  books instead of being handed a stranger's dataset.
- **Rank viable candidates ahead of rejected ones.** Selection considers whether a
  candidate would survive classification before comparing scores. Ranking on raw
  score alone let a candidate that was going to be rejected anyway outrank a
  lower-scoring one that would have verified — and since only the winner is
  classified, the reference came back `not_found` with a usable record sitting one
  position below it.
- **Each record author satisfies at most one cited author.** Whole-word
  containment without consuming matched names let a single compound record name
  ("Toder Alon") match several cited names ("Alon", "Toder") and score a perfect
  author overlap off one genuinely shared author.
- **`extractYear` falls back to `issued`** when `published` is absent, which is
  common on book chapters and older deposits.

Measured on a 20-case benchmark built from real quick-check telemetry, with
ground-truth DOIs established from Crossref (`bench/`, and the v1.3.1 baseline
frozen in `bench/run.ts` rather than imported, so it cannot drift with the
implementation it is compared against):

| variant | correct | wrong record attached | false confirm | missed |
| --- | --- | --- | --- | --- |
| 1.3.1 | 6 | 10 | 3 | 1 |
| 1.4.0 | 17 | 0 | 3 | 0 |

The three residual false confirms are one class: a book or piece of grey
literature with no Crossref record of its own, where a *different* work shares the
cited author's surname and year. That is the same signal shape as the correct
`hiller` and `gurr` matches (right author, right year, citation's title wrong), so
rejecting it would lose those; separating them needs venue, page or author-initial
evidence the citations do not reliably carry. They are reported as `partial_match`
with an explicit title-mismatch warning, never as `verified`, and
`test/match-score.test.ts` documents the tradeoff rather than hiding it.

## [1.3.1] - 2026-07-21

- **429 resilience:** `fetchRetry` now honors the server's `Retry-After` header on
  HTTP 429 and shares the wait across all requests to the same host (with jitter),
  so a parallel batch no longer retries straight back into the same rate-limit
  window. Previously a burst against Crossref's anonymous pool could fail an
  entire scan's worth of references as `check_failed`.
- **Salvage sweep:** after the parallel check loop, references that ended
  `check_failed` on transient network failures are re-checked once, sequentially,
  under a 60s wall-clock budget (`quickCheck` and `checkDocument`).
- **Fix OpenAlex enrichment:** the `/works` lookup selected the invalid field
  `is_oa` (valid field is `open_access`), so OpenAlex answered HTTP 400 and
  every citation silently lost its citation-count / open-access enrichment.

## [1.3.0] - 2026-06-09

- **MCP server (`citecheck-mcp`):** verify references from an AI agent via three tools —
  `verify_reference`, `check_bibliography`, `check_document`. Action-first output designed
  for an LLM; inherits citecheck's conservatism (a "not found" is not a "fabricated" verdict)
  and the existing input guards.
- **Claude Code plugin:** bundles the MCP server and a `verify-sources` skill that has the
  agent verify sources proactively after writing cited content.
- Library: `verifyReference(ref)` is now a public export.

## [1.2.0] - 2026-06-05

### Added

- `citecheck/extract` subpath export exposing `locateBibliography` and
  `segmentReferences` without pulling in the `mammoth` document-parsing
  dependency, so other tools can reuse the section-location and segmentation
  logic directly.

### Changed

- Widened the recognized bibliography-heading vocabulary (additional English,
  German, Spanish/Portuguese and Italian headings) so the section is located in
  more documents.

## [1.1.1] - 2026-06-05

### Fixed

- Bibliography extraction now stops at thesis back-matter sections (e.g.
  appendices, lists of abbreviations, statutory declarations) instead of
  swallowing them as references, eliminating phantom "references" after the real
  bibliography ends.

## [1.1.0] - 2026-06-05

### Added

- Document upload and reference extraction: point citecheck at a `.docx`,
  `.txt`, or `.md` file and it locates the bibliography section, splits it into
  individual references, and runs the same existence check used for
  `.bib` / `.ris` / CSL-JSON.

## [1.0.0] - 2026-06-02

### Added

- Initial release: check whether the references in a `.bib`, `.ris`, or CSL-JSON
  bibliography exist (via Crossref and OpenAlex), flag retracted works (Crossref
  retraction metadata), and surface sources in DOAJ-listed open-access journals.
- CLI with `--json`, `--only-issues`, `--mailto`, and `--no-color` options and
  CI-friendly exit codes.
- Programmatic library API (`quickCheck`, `parseBib`, `parseRis`,
  `parseCslJson`).

[1.3.0]: https://github.com/tobiasosDev/citecheck/releases/tag/v1.3.0
[1.2.0]: https://github.com/tobiasosDev/citecheck/releases/tag/v1.2.0
[1.1.1]: https://github.com/tobiasosDev/citecheck/releases/tag/v1.1.1
[1.1.0]: https://github.com/tobiasosDev/citecheck/releases/tag/v1.1.0
[1.0.0]: https://github.com/tobiasosDev/citecheck/releases/tag/v1.0.0
