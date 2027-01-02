"use client";

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/**
 * Subscribes to live changes as the person signed in, and returns the cleanup.
 *
 * A channel joins with whatever token the client has at that moment, and right
 * after a page loads it has none: the session is still being read. Joining then
 * counts as a signed-out visitor, whom Row Level Security shows nothing, so the
 * channel says it is connected and stays silent. The token is passed explicitly
 * because realtime.setAuth() on its own can return early when two callers race.
 */
export function subscribeSignedIn(
  supabase: SupabaseClient<Database>,
  channel: RealtimeChannel,
): () => void {
  let closed = false;

  void (async () => {
    const { data } = await supabase.auth.getSession();
    // No session means nothing to listen for; the next page load asks to sign in.
    if (closed || !data.session) return;
    await supabase.realtime.setAuth(data.session.access_token);
    if (!closed) channel.subscribe();
  })();

  return () => {
    closed = true;
    void supabase.removeChannel(channel);
  };
}
