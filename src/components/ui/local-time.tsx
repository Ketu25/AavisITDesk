"use client";

import { absoluteTime } from "@/lib/format";
import type { Clock } from "@/lib/timezone";
import { useReaderClock } from "./use-reader-clock";

/** A date and time in the reader's zone, safe to server-render. */
export function LocalTime({ value, clock }: { value: string | null | undefined; clock: Clock }) {
  const reader = useReaderClock(clock);
  if (!value) return <>—</>;
  return <time dateTime={value}>{absoluteTime(value, reader)}</time>;
}
