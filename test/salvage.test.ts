import { test, expect, afterEach } from "bun:test";
import { quickCheck } from "../src/quick-check.js";
import { checkDocument } from "../src/document.js";
import { resetHostCooldowns } from "../src/http.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  resetHostCooldowns();
});

const watsonItem = {
  DOI: "10.1038/171737a0",
  title: ["Molecular structure of nucleic acids"],
  author: [{ family: "Watson" }, { family: "Crick" }],
  published: { "date-parts": [[1953]] },
};

/** Crossref fails hard (500, no Retry-After → plain backoff) for the first
 * `failCount` calls, then recovers. 500 (not 429) avoids the host cooldown so
 * the test exercises the salvage sweep itself, not the cooldown. */
function flakyCrossref(failCount: number) {
  let crossrefCalls = 0;
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.includes("crossref")) {
      crossrefCalls++;
      if (crossrefCalls <= failCount) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ message: { items: [watsonItem] } }), { status: 200 });
    }
    if (u.includes("openalex")) return new Response(JSON.stringify({}), { status: 200 });
    if (u.includes("doaj")) return new Response(JSON.stringify({ total: 0 }), { status: 200 });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  return () => crossrefCalls;
}

test("quickCheck salvage sweep re-runs check_failed refs after the burst", async () => {
  // 3 attempts per request (retries=2) all fail in the first sweep; the salvage
  // sweep's fresh attempt succeeds.
  flakyCrossref(3);
  const { citations } = await quickCheck([
    { id: "w", title: "Molecular structure of nucleic acids", author: [{ family: "Watson" }] },
  ]);
  expect(citations).toHaveLength(1);
  expect(citations[0].status).not.toBe("check_failed");
}, 20_000);

test("checkDocument salvage sweep re-runs check_failed refs", async () => {
  flakyCrossref(3);
  const text = [
    "References",
    "",
    "Watson, J. D., & Crick, F. H. C. (1953). Molecular structure of nucleic acids. Nature, 171, 737-738.",
    "Watson, J. D., & Crick, F. H. C. (1953). Molecular structure of nucleic acids. Nature, 171, 737-738.",
  ].join("\n");
  const doc = await checkDocument({
    bytes: new TextEncoder().encode(text),
    filename: "refs.txt",
  });
  // First ref burns the 3 failures; it must be salvaged, and no ref may end
  // check_failed once Crossref has recovered.
  for (const c of doc.result.citations) {
    expect(c.status).not.toBe("check_failed");
  }
}, 20_000);

test("refs that keep failing in the salvage sweep stay check_failed", async () => {
  flakyCrossref(Infinity);
  const { citations } = await quickCheck([
    { id: "w", title: "Molecular structure of nucleic acids" },
  ]);
  expect(citations[0].status).toBe("check_failed");
  expect(citations[0].warnings.join(" ")).toMatch(/Crossref/);
}, 30_000);
