"use client";

import { RAIL } from "./rail";
import { useReaderClock } from "@/components/ui/use-reader-clock";
import { dayLabel, type Clock } from "@/lib/timezone";
import { cn } from "@/lib/utils";

/**
 * Breaks the stream by day. On a ticket that ran for a week this is the
 * difference between a wall of entries and a record you can navigate.
 */
export function DayDivider({
  at,
  clock,
  className,
}: {
  at: string;
  clock: Clock;
  className?: string;
}) {
  const reader = useReaderClock(clock);
  return (
    <li className={cn("relative", RAIL, className)}>
      <div className="flex items-center gap-3 py-1">
        <span className="eyebrow rounded-full border border-line bg-canvas px-2 py-0.5">
          {dayLabel(at, reader)}
        </span>
        <span aria-hidden className="h-px flex-1 bg-line" />
      </div>
    </li>
  );
}
