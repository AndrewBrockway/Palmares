import { describe, expect, it } from "vitest";
import { ownEventInput, ownSlug, surfaceOf, SURFACES } from "./input";

const start = { label: "Cardiff", detail: "Wales, United Kingdom", lat: 51.48, lng: -3.18, country: "GB" };
const base = { name: "Carten 100", kind: "charity", date: "2027-05-08", start, finish: null, distanceKm: "172", elevationM: "", surface: "road", cutoffHours: "", url: "" };

describe("own events", () => {
  it("accepts a form's worth of strings and blanks", () => {
    const e = ownEventInput.parse(base);
    expect(e.distanceKm).toBe(172);
    expect(e.elevationM).toBeNull();
    expect(e.cutoffHours).toBeNull();
    expect(e.url).toBeNull();
    expect(e.signedUp).toBe(false);
  });

  it("allows an event with no date yet", () => {
    expect(ownEventInput.parse({ ...base, date: "" }).date).toBeNull();
  });

  it("rejects bad input", () => {
    expect(ownEventInput.safeParse({ ...base, name: "x" }).success).toBe(false);
    expect(ownEventInput.safeParse({ ...base, distanceKm: "" }).success).toBe(false);
    expect(ownEventInput.safeParse({ ...base, kind: "race" }).success).toBe(false);
    expect(ownEventInput.safeParse({ ...base, url: "javascript:alert(1)" }).success).toBe(false);
    expect(ownEventInput.safeParse({ ...base, start: { ...start, lat: 120 } }).success).toBe(false);
  });

  it("makes slugs that cannot collide with the shared calendar", () => {
    expect(ownSlug("Taff Trail Challenge!", "ab12")).toBe("my-taff-trail-challenge-ab12");
    expect(ownSlug("Tour de Môn", "ab12")).toBe("my-tour-de-mon-ab12");
    expect(ownSlug("???", "ab12")).toBe("my-event-ab12");
    expect(ownSlug("Same ride")).not.toBe(ownSlug("Same ride"));
  });

  it("round trips the surface through its factor", () => {
    for (const k of Object.keys(SURFACES) as (keyof typeof SURFACES)[]) expect(surfaceOf(SURFACES[k].factor)).toBe(k);
  });
});
