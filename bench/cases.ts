import type { CslItemData } from "../src/types.js";

/**
 * Benchmark corpus for the DOI-less match path.
 *
 * Every entry is a real reference taken verbatim from Acurio quick-check
 * telemetry (`quick_check_server_completed` / `quick_check_low_yield_diagnostics`
 * input_text, 2026-07-27 .. 2026-07-29) — the pastes that produced zero or
 * near-zero verified references in production.
 *
 * `expectedDoi` is not a guess: each one was established by querying Crossref
 * with the full bibliographic string (title + authors + year + venue) and reading
 * the top results. `bench/probe-ground-truth.ts` reproduces that evidence.
 * `expectedDoi: null` means Crossref genuinely has no record for the work, so the
 * only correct behaviour is to attach nothing.
 */
export interface BenchCase {
  label: string;
  item: CslItemData;
  /** DOI(s) that would be a correct identification. `null` = no correct record exists. */
  expectedDoi: string[] | null;
  /** Statuses that are acceptable for a correct identification. */
  acceptable: string[];
  why: string;
}

function csl(
  id: string,
  title: string,
  authors: string[],
  year?: number,
  container?: string,
): CslItemData {
  return {
    id,
    title,
    author: authors.map((family) => ({ family })),
    ...(year ? { issued: { "date-parts": [[year]] } } : {}),
    ...(container ? { "container-title": container } : {}),
  } as CslItemData;
}

export const cases: BenchCase[] = [
  {
    label: "hiller-2006-wrong-title",
    item: csl("hiller", "Grundsätze der Humankapitaltheorie", ["Hiller"], 2006, "WiSt - Wirtschaftswissenschaftliches Studium"),
    expectedDoi: ["10.15358/0340-1650-2006-5-285"],
    acceptable: ["partial_match"],
    why: "Author, journal, year and pages are right; only the title is wrong. Correct answer names the real record and says the title differs.",
  },
  {
    label: "becker-1993-shortened-record",
    item: csl("becker", "Human Capital: A Theoretical and Empirical Analysis, with Special Reference to Education", ["Becker"], 1993),
    expectedDoi: ["10.7208/chicago/9780226041223.001.0001"],
    acceptable: ["verified", "partial_match"],
    why: "Crossref stores the Chicago monograph under the short title 'Human Capital'.",
  },
  {
    label: "wooldridge-2016-textbook-absent",
    item: csl("wooldridge", "Introductory Econometrics: A Modern Approach", ["Wooldridge"], 2016),
    expectedDoi: null,
    acceptable: ["not_found", "not_checkable"],
    why: "The textbook itself has no Crossref record; the top hit is an R data package by a different author.",
  },
  {
    label: "mccombs-1972",
    item: csl("mccombs", "THE AGENDA-SETTING FUNCTION OF MASS MEDIA", ["McCombs", "Shaw"], 1972),
    expectedDoi: ["10.1086/267990"],
    acceptable: ["verified"],
    why: "Public Opinion Quarterly 36(2). Exact record exists.",
  },
  {
    label: "watson-1988-mangled-author",
    item: csl("watson", "Development and Validation of Brief Measures of Positive and Negative Affect: The PANAS Scales", ["Watson", "Anna", "Tellegen"], 1988),
    expectedDoi: ["10.1037/0022-3514.54.6.1063"],
    acceptable: ["verified"],
    why: "The citation mangles Clark into 'Anna'; two of three names still match.",
  },
  {
    label: "petty-1986-review-outranks-original",
    item: csl("petty", "Communication and Persuasion: Central and Peripheral Routes to Attitude Change", ["Petty", "Cacioppo"], 1986),
    expectedDoi: ["10.1007/978-1-4612-4964-1"],
    acceptable: ["verified", "partial_match"],
    why: "Crossref ranks a 1988 review with a verbatim title above the 1986 book.",
  },
  {
    label: "fredricks-2004",
    item: csl("fredricks", "School Engagement: Potential of the Concept, State of the Evidence", ["Fredricks", "Blumenfeld", "Paris"], 2004, "Review of Educational Research"),
    expectedDoi: ["10.3102/00346543074001059"],
    acceptable: ["verified"],
    why: "Exact record, rank 1 with a full query.",
  },
  {
    label: "cohen-1988-reissue-year",
    item: csl("cohen", "Statistical power analysis for the behavioral sciences", ["Cohen"], 1988),
    expectedDoi: ["10.4324/9780203771587"],
    acceptable: ["verified", "partial_match"],
    why: "Crossref dates the Routledge reissue 2013; same work, same author.",
  },
  {
    label: "mayer-2002-chapter",
    item: csl("mayer", "Multimedia Learning", ["Mayer"], 2002, "The Psychology of Learning and Motivation"),
    expectedDoi: ["10.1016/s0079-7421(02)80005-6"],
    acceptable: ["verified"],
    why: "Book chapter, exact record.",
  },
  {
    label: "ito-no-year",
    item: csl("ito", "Negative Information Weighs More Heavily on the Brain: The Negativity Bias in Evaluative Categorizations", ["Ito", "Larsen", "Smith", "Cacioppo"]),
    expectedDoi: ["10.1037/0022-3514.75.4.887", "10.7551/mitpress/3077.003.0041"],
    acceptable: ["verified", "partial_match"],
    why: "Cited with 'o. J.' (no year); both the 1998 article and the 2002 reprint are legitimate identifications.",
  },
  {
    label: "gurr-2021-preprint-title",
    item: csl("gurr", "Examining Avoidance of Ongoing Political Issues in the News: A Longitudinal Study of the Impact of Audience Issue Fatigue", ["Gurr", "Metag"], 2021),
    expectedDoi: ["10.1080/15205436.2021.1956543"],
    acceptable: ["partial_match", "suspicious"],
    why: "Cited under its working title; the published article is titled differently but has the same authors and year.",
  },
  {
    label: "blanz-2021-german-monograph",
    item: csl("blanz", "Forschungsmethoden und Statistik für die soziale Arbeit: Grundlagen und Anwendungen", ["Blanz"], 2021),
    expectedDoi: ["10.17433/978-3-17-039819-1"],
    acceptable: ["verified"],
    why: "German Kohlhammer monograph, exact record, rank 1 with a full query.",
  },
  {
    label: "alon-2025-compound-names",
    item: csl("alon", "Media Modalities and the Spread of Fake News: Diagnosticity and Involvement Effects", ["Alon", "Rahimi", "Tahar"], 2025),
    expectedDoi: ["10.34190/ecsm.12.1.3642"],
    acceptable: ["verified"],
    why: "Crossref lists compound family names (Toder Alon, Daniels Rahimi).",
  },
  {
    label: "brown-2015-book-absent",
    item: csl("brown", "Confirmatory factor analysis for applied research", ["Brown"], 2015),
    expectedDoi: null,
    acceptable: ["not_found", "not_checkable"],
    why: "Guilford book, no Crossref record; top hits are unrelated chapters and a review of the 2006 edition.",
  },
  {
    label: "field-2024-typo-book-absent",
    item: csl("field", "DISCOVERING STATISTICS USING BM SPSS STATISTICS", ["Field"], 2024),
    expectedDoi: null,
    acceptable: ["not_found", "not_checkable"],
    why: "Typo for 'IBM', and the textbook has no Crossref record anyway.",
  },
  {
    label: "bortz-1999-edition-absent",
    item: csl("bortz", "Statistik für Sozialwissenschaftler", ["Bortz"], 1999),
    expectedDoi: null,
    acceptable: ["not_found", "not_checkable"],
    why: "The 1999 5th edition is not in Crossref; the 2010 Bortz/Schuster book is a different title.",
  },
  {
    label: "dorer-2022-grey-literature",
    item: csl("dorer", "ESS Round 11 Translation Guidelines", ["Dorer"], 2022),
    expectedDoi: null,
    acceptable: ["not_found", "not_checkable"],
    why: "Survey project documentation, not a registered publication.",
  },

  // ---- Negative controls -------------------------------------------------
  // A richer query makes Crossref return more plausible-looking candidates, so
  // the fix must be checked for the opposite failure too: confirming something
  // that does not exist. Real author names, real-sounding venues, invented works.
  {
    label: "control-fabricated-de",
    item: csl("fake-de", "Zur Neuvermessung der digitalen Selbstwirksamkeit in Schweizer Hochschulen", ["Hiller"], 2019, "WiSt - Wirtschaftswissenschaftliches Studium"),
    expectedDoi: null,
    acceptable: ["not_found", "suspicious"],
    why: "Invented German title attached to a real author and a real journal.",
  },
  {
    label: "control-fabricated-en",
    item: csl("fake-en", "Longitudinal Effects of Ambient Podcast Exposure on Adolescent Numerical Cognition", ["Mayer", "Moreno"], 2013, "Journal of Educational Psychology"),
    expectedDoi: null,
    acceptable: ["not_found", "suspicious"],
    why: "Invented English title attached to two real co-authors in their real field.",
  },
  {
    label: "control-fabricated-generic",
    item: csl("fake-generic", "Grundsätze der nachhaltigen Unternehmensführung", ["Becker"], 2020),
    expectedDoi: null,
    acceptable: ["not_found", "suspicious"],
    why: "Generic German title starting with the same function words as the sheep-breeding trap.",
  },
];
