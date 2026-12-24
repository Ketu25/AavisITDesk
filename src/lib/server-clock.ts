import { cookies } from "next/headers";
import { TZ_COOKIE, safeTimeZone, type Clock } from "@/lib/timezone";

/**
 * The clock a server-rendered page writes its dates with: now, in the zone the
 * reader's browser last reported. UTC on a first visit, before it has.
 */
export async function serverClock(): Promise<Clock> {
  const timeZone = safeTimeZone((await cookies()).get(TZ_COOKIE)?.value) ?? "UTC";
  return { now: Date.now(), timeZone, locale: "en-US" };
}
