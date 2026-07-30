import { describe, expect, it } from "bun:test";
import {
  assessCandidate,
  authorAgreement,
  classifyCandidate,
  contentTokens,
  titleAgreement,
  yearAgreement,
} from "../src/match-score.js";
import { normalizeTitle, buildBibliographicQuery, pickBestCandidate } from "../src/quick-check.js";
import type { CrossrefWork } from "../src/crossref.js";

/** Shorthand: assess a citation against a candidate using normalized titles. */
function assess(args: {
  srcTitle: string;
  candTitle: string;
  srcAuthors?: string[];
  candAuthors?: string[];
  srcYear?: number;
  candYear?: number;
}) {
  return assessCandidate({
    srcTitleNormalized: normalizeTitle(args.srcTitle),
    candTitleNormalized: normalizeTitle(args.candTitle),
    srcAuthors: args.srcAuthors?.map((family) => ({ family })),
    candAuthors: args.candAuthors?.map((family) => ({ family })),
    srcYear: args.srcYear,
    candYear: args.candYear,
  });
}

function verdict(args: Parameters<typeof assess>[0]) {
  return classifyCandidate(assess(args)).verdict;
}

describe("contentTokens", () => {
  it("drops German and English function words", () => {
    expect(contentTokens(normalizeTitle("Die Grundsätze der Schafzüchtung"))).toEqual([
      "grundsatze",
      "schafzuchtung",
    ]);
    expect(contentTokens(normalizeTitle("The Agenda-Setting Function of Mass Media"))).toEqual([
      "agendasetting",
      "function",
      "mass",
      "media",
    ]);
  });

  it("keeps the raw tokens when a title is nothing but function words", () => {
    // "Das Sein" is entirely function words; stripping them would leave an empty
    // token set that compares as zero similarity against every candidate.
    expect(contentTokens(normalizeTitle("Das Sein"))).toEqual(["das", "sein"]);
  });
});

describe("titleAgreement", () => {
  it("does not let a shared function word carry unrelated titles", () => {
    // The exact pair that produced the production bug: both titles start with
    // "Grundsätze der", nothing else is shared.
    const a = titleAgreement(
      normalizeTitle("Grundsätze der Humankapitaltheorie"),
      normalizeTitle("Die Grundsätze der Schafzüchtung"),
    );
    expect(a.shared).toBe(1);
    expect(a.agree).toBe(false);
    expect(a.score).toBeLessThan(0.5);
  });

  it("recognises a Crossref record that stores a shortened book title", () => {
    const a = titleAgreement(
      normalizeTitle("Human Capital: A Theoretical and Empirical Analysis, with Special Reference to Education"),
      normalizeTitle("Human Capital"),
    );
    expect(a.coverageCand).toBe(1);
    expect(a.agree).toBe(true);
  });

  it("requires more than one shared token before containment counts", () => {
    // "Die Humankapitaltheorie" is fully contained in the citation's title, but
    // on a single content token — not enough to call the titles identical, which
    // is correct here: the citation's title really is wrong.
    const a = titleAgreement(
      normalizeTitle("Grundsätze der Humankapitaltheorie"),
      normalizeTitle("Die Humankapitaltheorie"),
    );
    expect(a.shared).toBe(1);
    expect(a.agree).toBe(false);
  });
});

describe("authorAgreement", () => {
  it("treats a missing author list as unknown, not as disagreement", () => {
    const a = authorAgreement([{ family: "Hiller" }], []);
    expect(a.comparable).toBe(false);
    expect(a.signal).toBe("unknown");
  });

  it("flags fully disjoint author lists as disagreement", () => {
    const a = authorAgreement([{ family: "Hiller" }], [{ family: "Janke" }]);
    expect(a.comparable).toBe(true);
    expect(a.overlap).toBe(0);
    expect(a.signal).toBe("disagree");
  });

  it("matches compound family names on whole-word containment", () => {
    // Crossref stores "Toder Alon" where the citation says "Alon".
    const a = authorAgreement(
      [{ family: "Alon" }, { family: "Rahimi" }, { family: "Tahar" }],
      [{ family: "Toder Alon" }, { family: "Daniels Rahimi" }, { family: "Tahar" }],
    );
    expect(a.overlap).toBe(1);
    expect(a.signal).toBe("agree");
  });

  it("lets each record name satisfy at most one cited author", () => {
    // Without consuming matched names, both "Alon" and "Toder" would match the
    // single record name "Toder Alon" and score a perfect overlap off one real
    // shared author.
    const a = authorAgreement([{ family: "Alon" }, { family: "Toder" }], [{ family: "Toder Alon" }]);
    expect(a.overlap).toBe(0.5);
  });

  it("claims exact matches before containment matches", () => {
    // "Alon" must not be consumed by the compound name, leaving the exact
    // "Toder Alon" citation with nothing to match.
    const a = authorAgreement(
      [{ family: "Toder Alon" }, { family: "Alon" }],
      [{ family: "Toder Alon" }, { family: "Alon" }],
    );
    expect(a.overlap).toBe(1);
  });

  it("tolerates one mangled name in a three-author citation", () => {
    // Real telemetry: "Watson, D., Anna, L., & Tellegen, A." for Watson/Clark/Tellegen.
    const a = authorAgreement(
      [{ family: "Watson" }, { family: "Anna" }, { family: "Tellegen" }],
      [{ family: "Watson" }, { family: "Clark" }, { family: "Tellegen" }],
    );
    expect(a.signal).toBe("agree");
  });
});

describe("yearAgreement", () => {
  it("treats an edition-sized gap as noise, not evidence", () => {
    expect(yearAgreement(2016, 2017).signal).toBe("unknown");
  });

  it("treats a century-sized gap as disagreement", () => {
    expect(yearAgreement(2006, 1867).signal).toBe("disagree");
  });

  it("is unknown when the citation carries no year", () => {
    expect(yearAgreement(undefined, 1998).signal).toBe("unknown");
  });
});

describe("classifyCandidate — regressions from production telemetry", () => {
  it("rejects the sheep-breeding book for Hiller's economics article", () => {
    expect(
      verdict({
        srcTitle: "Grundsätze der Humankapitaltheorie",
        candTitle: "Die Grundsätze der Schafzüchtung",
        srcAuthors: ["Hiller"],
        candAuthors: ["Janke"],
        srcYear: 2006,
        candYear: 1867,
      }),
    ).toBe("rejected");
  });

  it("reports Hiller's real record as a partial match, not as verified", () => {
    // The citation's title is genuinely wrong; author, journal and year are right.
    // "Teilweise, der Titel weicht ab" is the truthful answer.
    expect(
      verdict({
        srcTitle: "Grundsätze der Humankapitaltheorie",
        candTitle: "Die Humankapitaltheorie",
        srcAuthors: ["Hiller"],
        candAuthors: ["Hiller"],
        srcYear: 2006,
        candYear: 2006,
      }),
    ).toBe("partial_match");
  });

  it("verifies Becker 1993 against the shortened Chicago monograph record", () => {
    expect(
      verdict({
        srcTitle:
          "Human Capital: A Theoretical and Empirical Analysis, with Special Reference to Education",
        candTitle: "Human Capital",
        srcAuthors: ["Becker"],
        candAuthors: ["Becker"],
        srcYear: 1993,
        candYear: 1993,
      }),
    ).toBe("verified");
  });

  it("verifies a citation whose year is missing but whose title and authors match", () => {
    expect(
      verdict({
        srcTitle:
          "Negative Information Weighs More Heavily on the Brain: The Negativity Bias in Evaluative Categorizations",
        candTitle:
          "Negative information weighs more heavily on the brain: The negativity bias in evaluative categorizations",
        srcAuthors: ["Ito", "Larsen", "Smith", "Cacioppo"],
        candAuthors: ["Ito", "Larsen", "Smith"],
        candYear: 1998,
      }),
    ).toBe("verified");
  });

  it("calls a reissue with an identical title and author a partial match", () => {
    // Cohen 1988 vs Crossref's 2013 Routledge reissue: right work, wrong year.
    expect(
      verdict({
        srcTitle: "Statistical power analysis for the behavioral sciences",
        candTitle: "Statistical Power Analysis for the Behavioral Sciences",
        srcAuthors: ["Cohen"],
        candAuthors: ["Cohen"],
        srcYear: 1988,
        candYear: 2013,
      }),
    ).toBe("partial_match");
  });

  it("rejects a derivative work whose author list shares nobody with the citation", () => {
    // Wooldridge's textbook vs an R data package derived from it (author: Shea).
    // Reporting "no record" lets an ISBN/library lookup handle the book instead
    // of pointing the user at a stranger's dataset.
    expect(
      verdict({
        srcTitle: "Introductory Econometrics: A Modern Approach",
        candTitle: 'wooldridge: 115 Data Sets from "Introductory Econometrics: A Modern Approach, 8e"',
        srcAuthors: ["Wooldridge"],
        candAuthors: ["Shea"],
        srcYear: 2016,
        candYear: 2017,
      }),
    ).toBe("rejected");
  });

  it("rejects a generic chapter heading that nothing but the title supports", () => {
    // Crossref's encyclopedia entries have no authors and swallow any citation
    // with a descriptive title.
    expect(
      verdict({
        srcTitle: "Confirmatory factor analysis for applied research",
        candTitle: "Confirmatory Factor Analysis",
        srcAuthors: ["Brown"],
        candAuthors: [],
        srcYear: 2015,
        candYear: 2017,
      }),
    ).toBe("rejected");
  });

  it("rejects a record that only shares an author with the citation", () => {
    // Same author, unrelated work, nothing else to corroborate: that identifies a
    // person, not a publication.
    expect(
      verdict({
        srcTitle: "ESS Round 11 Translation Guidelines",
        candTitle: "How useful? How important? How difficult?",
        srcAuthors: ["Dorer"],
        candAuthors: ["Dorer"],
      }),
    ).toBe("rejected");
  });

  it("still attaches a same-author, same-year record with a different title", () => {
    // Documented residual: this is the exact signal shape of the CORRECT Hiller
    // and Gurr matches (right author, right year, citation's title wrong), so it
    // cannot be rejected without losing those. Distinguishing them would need
    // venue or page evidence the citation does not always carry. The warning has
    // to carry the honesty instead.
    const c = classifyCandidate(
      assess({
        srcTitle: "ESS Round 11 Translation Guidelines",
        candTitle: "How useful? How important? How difficult?",
        srcAuthors: ["Dorer"],
        candAuthors: ["Dorer"],
        srcYear: 2022,
        candYear: 2022,
      }),
    );
    expect(c.verdict).toBe("partial_match");
    expect(c.warnings).toContain("Closest Crossref record has a different title than the reference.");
  });
});

describe("buildBibliographicQuery", () => {
  it("includes authors, year and venue, not just the title", () => {
    const q = buildBibliographicQuery({
      id: "x",
      title: "Grundsätze der Humankapitaltheorie",
      author: [{ family: "Hiller", given: "Tobias" }],
      issued: { "date-parts": [[2006]] },
      "container-title": "WiSt - Wirtschaftswissenschaftliches Studium",
    } as never);
    expect(q).toContain("Grundsätze der Humankapitaltheorie");
    expect(q).toContain("Hiller");
    expect(q).toContain("2006");
    expect(q).toContain("WiSt");
  });

  it("caps the author list so a 30-author paper does not swamp the query", () => {
    const q = buildBibliographicQuery({
      id: "x",
      title: "T",
      author: Array.from({ length: 30 }, (_, i) => ({ family: `Author${i}` })),
    } as never);
    expect(q).toContain("Author0");
    expect(q).toContain("Author2");
    expect(q).not.toContain("Author3");
  });
});

describe("pickBestCandidate", () => {
  it("prefers the 1986 original over a 1988 review with a more literal title", () => {
    // Crossref ranks a review of Petty & Cacioppo above the book itself; the
    // review's title is a verbatim copy, so title-only ranking picks it.
    const candidates: CrossrefWork[] = [
      {
        DOI: "10.2307/1422805",
        title: ["Communication and Persuasion: Central and Peripheral Routes to Attitude Change"],
        author: [{ family: "Massaro" }, { family: "Petty" }, { family: "Cacioppo" }],
        published: { "date-parts": [[1988]] },
      },
      {
        DOI: "10.1007/978-1-4612-4964-1",
        title: ["Communication and Persuasion"],
        author: [{ family: "Petty" }, { family: "Cacioppo" }],
        published: { "date-parts": [[1986]] },
      },
    ];
    const item = {
      id: "petty",
      title: "Communication and Persuasion: Central and Peripheral Routes to Attitude Change",
      author: [{ family: "Petty" }, { family: "Cacioppo" }],
      issued: { "date-parts": [[1986]] },
    } as never;
    const best = pickBestCandidate(item, normalizeTitle((item as any).title), 1986, candidates);
    expect(best?.work.DOI).toBe("10.1007/978-1-4612-4964-1");
    expect(classifyCandidate(best!.assessment).verdict).toBe("verified");
  });

  it("skips a higher-scoring candidate that would be rejected", () => {
    // The derivative scores higher on title alone but shares no author, so it is
    // rejected. Ranking on raw score would return it, the caller would classify
    // it as `rejected`, and the real record one position below would never be
    // seen — reporting `not_found` for a reference Crossref actually has.
    const candidates: CrossrefWork[] = [
      {
        DOI: "10.9999/derivative",
        title: ["A Companion Dataset to Introductory Econometrics: A Modern Approach"],
        author: [{ family: "Shea" }],
        published: { "date-parts": [[2016]] },
      },
      {
        DOI: "10.1111/real",
        title: ["Introductory Econometrics"],
        author: [{ family: "Wooldridge" }],
        published: { "date-parts": [[2016]] },
      },
    ];
    const item = {
      id: "w",
      title: "Introductory Econometrics: A Modern Approach",
      author: [{ family: "Wooldridge" }],
      issued: { "date-parts": [[2016]] },
    } as never;
    const best = pickBestCandidate(item, normalizeTitle((item as any).title), 2016, candidates);
    expect(best?.work.DOI).toBe("10.1111/real");
    expect(classifyCandidate(best!.assessment).verdict).not.toBe("rejected");
  });

  it("still returns the best rejected candidate when every candidate is rejected", () => {
    // The caller reports `not_found` either way, but it gets to see what Crossref
    // offered instead of a bare null.
    const candidates: CrossrefWork[] = [
      {
        DOI: "10.1007/sheep",
        title: ["Die Grundsätze der Schafzüchtung"],
        author: [{ family: "Janke" }],
        published: { "date-parts": [[1867]] },
      },
    ];
    const item = {
      id: "h",
      title: "Grundsätze der Humankapitaltheorie",
      author: [{ family: "Hiller" }],
      issued: { "date-parts": [[2006]] },
    } as never;
    const best = pickBestCandidate(item, normalizeTitle((item as any).title), 2006, candidates);
    expect(best?.work.DOI).toBe("10.1007/sheep");
    expect(classifyCandidate(best!.assessment).verdict).toBe("rejected");
  });

  it("returns null for an empty candidate list", () => {
    expect(pickBestCandidate({ id: "x", title: "T" } as never, "t", 2020, [])).toBeNull();
  });
});
