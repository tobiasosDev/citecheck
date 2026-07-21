import { test, expect, afterEach } from "bun:test";
import { fetchRetry, resetHostCooldowns, parseRetryAfterMs } from "../src/http.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  resetHostCooldowns();
});

function jsonRes(status: number, headers: Record<string, string> = {}) {
  return new Response("{}", { status, headers });
}

test("fetchRetry honors Retry-After on 429 before retrying", async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return calls === 1 ? jsonRes(429, { "Retry-After": "1" }) : jsonRes(200);
  }) as typeof fetch;

  const t0 = performance.now();
  const res = await fetchRetry("https://api.example.org/works");
  const elapsed = performance.now() - t0;

  expect(res.status).toBe(200);
  expect(calls).toBe(2);
  // Must wait ~1s as instructed by the server, not the old 300ms fixed backoff.
  expect(elapsed).toBeGreaterThanOrEqual(900);
});

test("a 429 sets a shared per-host cooldown that other requests respect", async () => {
  const fetchTimes: number[] = [];
  let calls = 0;
  const t0 = performance.now();
  globalThis.fetch = (async () => {
    fetchTimes.push(performance.now() - t0);
    calls++;
    return calls === 1 ? jsonRes(429, { "Retry-After": "1" }) : jsonRes(200);
  }) as typeof fetch;

  // First request hits the 429; a second request to the SAME host issued right
  // after must not fire its first fetch until the cooldown has passed.
  const p1 = fetchRetry("https://api.example.org/a");
  await new Promise((r) => setTimeout(r, 50));
  const p2 = fetchRetry("https://api.example.org/b");
  await Promise.all([p1, p2]);

  // calls: 1 = the 429, then two post-cooldown 200s.
  expect(calls).toBe(3);
  const postCooldown = fetchTimes.slice(1);
  for (const t of postCooldown) expect(t).toBeGreaterThanOrEqual(900);
});

test("a request to a DIFFERENT host is not blocked by the cooldown", async () => {
  const t0 = performance.now();
  let otherHostAt = -1;
  let calls = 0;
  globalThis.fetch = (async (url: string | URL) => {
    calls++;
    const u = String(url);
    if (u.includes("example.org")) {
      return calls === 1 ? jsonRes(429, { "Retry-After": "1" }) : jsonRes(200);
    }
    otherHostAt = performance.now() - t0;
    return jsonRes(200);
  }) as typeof fetch;

  const p1 = fetchRetry("https://api.example.org/a");
  await new Promise((r) => setTimeout(r, 50));
  await fetchRetry("https://api.other.org/b");
  await p1;

  expect(otherHostAt).toBeGreaterThanOrEqual(0);
  expect(otherHostAt).toBeLessThan(500);
});

test("Retry-After parsing: seconds, HTTP-date, cap, garbage", () => {
  const mk = (v: string) => new Response("{}", { status: 429, headers: { "Retry-After": v } });
  expect(parseRetryAfterMs(mk("2"))).toBe(2000);
  expect(parseRetryAfterMs(mk("3600"))).toBe(30_000); // capped
  const date = new Date(Date.now() + 5000).toUTCString();
  const ms = parseRetryAfterMs(mk(date));
  expect(ms).toBeGreaterThan(3000);
  expect(ms).toBeLessThanOrEqual(5000);
  expect(parseRetryAfterMs(mk("soon"))).toBeUndefined();
  expect(parseRetryAfterMs(new Response("{}", { status: 429 }))).toBeUndefined();
});

test("5xx transient errors still retry with backoff and succeed", async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return calls <= 2 ? jsonRes(503) : jsonRes(200);
  }) as typeof fetch;

  const res = await fetchRetry("https://api.example.org/works");
  expect(res.status).toBe(200);
  expect(calls).toBe(3);
});

test("exhausted retries on 429 still throw so callers can flag check_failed", async () => {
  globalThis.fetch = (async () => jsonRes(429, { "Retry-After": "0" })) as typeof fetch;
  await expect(fetchRetry("https://api.example.org/works", { retries: 1 })).rejects.toThrow(
    /transient HTTP 429/,
  );
});
