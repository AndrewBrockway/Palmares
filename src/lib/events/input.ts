/**
 * The shape of an event a rider adds for themselves, and the rules for
 * checking it. No database here, so the form rules can be tested on their own.
 */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { EVENT_KINDS } from "./kinds";

export const OWN_SOURCE = "rider";
export const OWN_ROUTE = "The route";

/** Time multiplier by surface, in the same terms the readiness engine uses. */
export const SURFACES = {
  road: { label: "Tarmac", factor: 1 },
  mixed: { label: "Mixed, some gravel or towpath", factor: 1.06 },
  rough: { label: "Mostly gravel or trail", factor: 1.15 },
} as const;
export type Surface = keyof typeof SURFACES;

export const KINDS = ["sportive", "charity", "audax", "gravel", "trail", "club", "other"] as const satisfies readonly (keyof typeof EVENT_KINDS)[];

const place = z.object({
  label: z.string().trim().min(1).max(80),
  detail: z.string().trim().max(120).default(""),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  country: z.string().trim().length(2).default("GB"),
});

const blankToNull = (v: unknown) => (v === "" || v === undefined ? null : v);

export const ownEventInput = z.object({
  name: z.string().trim().min(3, "Give the event a name").max(80),
  kind: z.enum(KINDS),
  date: z.preprocess(blankToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").nullable()),
  start: place,
  finish: place.nullable(),
  distanceKm: z.coerce.number({ message: "Enter the distance in km" }).min(1, "Enter the distance in km").max(2500),
  elevationM: z.preprocess(blankToNull, z.coerce.number().min(0).max(40000).nullable()),
  surface: z.enum(["road", "mixed", "rough"]),
  cutoffHours: z.preprocess(blankToNull, z.coerce.number().min(0.5).max(200).nullable()),
  url: z.preprocess(blankToNull, z.string().trim().url("Use a full web address").regex(/^https?:\/\//i, "Use a full web address").max(300).nullable()),
  signedUp: z.boolean().default(false),
});
export type OwnEventInput = z.infer<typeof ownEventInput>;

export const surfaceOf = (factor: number): Surface => (factor >= 1.12 ? "rough" : factor > 1.01 ? "mixed" : "road");

/** Slugs carry a random tail so two riders can add the same ride without clashing. */
export function ownSlug(name: string, tail = randomBytes(4).toString("hex")): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `my-${base || "event"}-${tail}`;
}
