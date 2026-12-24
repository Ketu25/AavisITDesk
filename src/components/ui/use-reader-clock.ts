"use client";

import { useIsClient } from "@/components/motion/use-is-client";
import { safeTimeZone, type Clock } from "@/lib/timezone";
import { useNow } from "./use-now";

const browserTimeZone = () => safeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);

/**
 * The server's clock for the server render and the hydration pass, the
 * reader's own from then on. Dates written with it match on both sides first,
 * and are then corrected if the server had the wrong zone — a first visit, or
 * a laptop that has travelled.
 */
export function useReaderClock(server: Clock): Clock {
  const now = useNow();
  if (now === null) return server;
  return { now, timeZone: browserTimeZone() ?? server.timeZone };
}

/** Just the zone, for what depends on the reader's day but not on the time. */
export function useReaderTimeZone(server: Clock): string {
  const isClient = useIsClient();
  return (isClient ? browserTimeZone() : null) ?? server.timeZone;
}
