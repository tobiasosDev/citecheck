import { test, expect, afterEach } from "bun:test";
import { lookupByDoi } from "../src/openalex.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("lookupByDoi selects open_access (is_oa alone is not a valid select field)", async () => {
  let captured = "";
  globalThis.fetch = (async (url: string | URL) => {
    captured = String(url);
    return new Response(
      JSON.stringify({ id: "W1", cited_by_count: 9000, open_access: { is_oa: true } }),
      { status: 200 },
    );
  }) as typeof fetch;

  const work = await lookupByDoi("10.1038/171737a0");
  const select = new URL(captured).searchParams.get("select") ?? "";
  const fields = select.split(",");
  expect(fields).toContain("open_access");
  // Top-level `is_oa` is rejected by OpenAlex with HTTP 400 — it must be gone.
  expect(fields).not.toContain("is_oa");
  expect(work?.open_access?.is_oa).toBe(true);
});
