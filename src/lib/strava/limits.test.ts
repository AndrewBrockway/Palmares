import { describe, expect, it } from "vitest";
import { blockedAfter429, budget, nextDay, nextQuarter, parsePair, usageFromHeaders, type Usage } from "./limits";

const at = (iso: string) => new Date(iso);
const usage = (over: Partial<Usage> = {}): Usage => ({
  shortUsed: 10,
  shortLimit: 100,
  dayUsed: 200,
  dayLimit: 1000,
  seenAt: at("2026-12-11T10:05:00Z"),
  blockedUntil: null,
  ...over,
});
const headers = (h: Record<string, string>) => (name: string) => h[name] ?? null;

describe("Strava limits", () => {
  it("reads header pairs", () => {
    expect(parsePair("100,1000")).toEqual([100, 1000]);
    expect(parsePair(" 7 , 42 ")).toEqual([7, 42]);
    expect(parsePair("nonsense")).toBeNull();
    expect(parsePair(null)).toBeNull();
  });

  it("knows when each window resets", () => {
    expect(nextQuarter(at("2026-12-11T10:05:30Z")).toISOString()).toBe("2026-12-11T10:15:00.000Z");
    expect(nextQuarter(at("2026-12-11T10:45:00Z")).toISOString()).toBe("2026-12-11T11:00:00.000Z");
    expect(nextDay(at("2026-12-11T23:59:00Z")).toISOString()).toBe("2026-12-12T00:00:00.000Z");
  });

  it("takes the tighter of the overall and read allowances", () => {
    const now = at("2026-12-11T10:05:00Z");
    const u = usageFromHeaders(
      headers({ "x-ratelimit-usage": "20,300", "x-ratelimit-limit": "200,2000", "x-readratelimit-usage": "20,300", "x-readratelimit-limit": "100,1000" }),
      now,
    );
    expect(u).toEqual({ shortUsed: 20, shortLimit: 100, dayUsed: 300, dayLimit: 1000, seenAt: now });
    expect(usageFromHeaders(headers({}), now)).toBeNull();
  });

  it("has room when nothing is known or plenty is left", () => {
    expect(budget(null, at("2026-12-11T10:06:00Z")).ok).toBe(true);
    const b = budget(usage(), at("2026-12-11T10:06:00Z"));
    expect(b).toEqual({ ok: true, left: 85 });
  });

  it("stops short of the 15-minute limit and says when it clears", () => {
    const b = budget(usage({ shortUsed: 96 }), at("2026-12-11T10:06:00Z"));
    expect(b).toEqual({ ok: false, window: "short", until: at("2026-12-11T10:15:00Z") });
  });

  it("forgets a reading from an earlier window", () => {
    expect(budget(usage({ shortUsed: 100 }), at("2026-12-11T10:16:00Z")).ok).toBe(true);
    expect(budget(usage({ dayUsed: 1000 }), at("2026-12-12T00:01:00Z")).ok).toBe(true);
  });

  it("stops short of the daily limit until midnight UTC", () => {
    const b = budget(usage({ dayUsed: 985 }), at("2026-12-11T10:06:00Z"));
    expect(b).toEqual({ ok: false, window: "day", until: at("2026-12-12T00:00:00Z") });
  });

  it("checks room for a whole job, not just one request", () => {
    expect(budget(usage(), at("2026-12-11T10:06:00Z"), 90).ok).toBe(false);
  });

  it("respects a block after a 429", () => {
    const now = at("2026-12-11T10:06:00Z");
    const short = blockedAfter429(usage({ shortUsed: 100 }), now);
    expect(short).toEqual(at("2026-12-11T10:15:00Z"));
    expect(budget(usage({ blockedUntil: short }), now)).toEqual({ ok: false, window: "short", until: short });
    const day = blockedAfter429(usage({ dayUsed: 1000 }), now);
    expect(budget(usage({ blockedUntil: day }), now)).toMatchObject({ ok: false, window: "day" });
    expect(budget(usage({ blockedUntil: short }), at("2026-12-11T10:15:01Z")).ok).toBe(true);
  });
});
