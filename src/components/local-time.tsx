"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/**
 * A time shown in the reader's own time zone. The server does not know it, so the
 * first render says UTC and the browser swaps in local time.
 */
export function LocalTime({ iso, withDay = false }: { iso: string; withDay?: boolean }) {
  const opts: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", ...(withDay ? { day: "numeric", month: "short" } : {}) };
  const text = useSyncExternalStore(
    noop,
    () => new Date(iso).toLocaleString("en-GB", opts),
    () => `${new Date(iso).toLocaleString("en-GB", { ...opts, timeZone: "UTC" })} UTC`,
  );
  return <time dateTime={iso}>{text}</time>;
}
