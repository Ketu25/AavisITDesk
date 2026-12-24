"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { ApiClientError } from "@/lib/api";

function sameOrder(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * An order the admin changes a step at a time, or by dragging inside a motion
 * `Reorder.Group`, saved as a whole list.
 *
 * A move shows at once and stays until the server's order catches up — the
 * page also refreshes for unrelated reasons, and snapping back to a stale
 * order mid-save would look like the move was lost. Saves are serialised and
 * always send the newest order, so quick successive moves cannot land out of
 * sequence. If the server's order changes underneath while nothing is being
 * saved (another admin), the server wins. The same rules as the routing list.
 */
export function useSavedOrder(
  serverIds: string[],
  serverKey: string,
  save: (ids: string[]) => Promise<unknown>,
) {
  const router = useRouter();
  const { push } = useToast();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const inFlight = useRef(false);
  const queued = useRef<string[] | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragStartOrder = useRef<string[]>([]);
  const latestOrder = useRef<string[]>([]);

  const known = new Set(serverIds);
  const orderIds = draft
    ? [...draft.filter((id) => known.has(id)), ...serverIds.filter((id) => !draft.includes(id))]
    : serverIds;

  // An item deleted mid-drag never gets its drop, so it stops counting.
  const dragging = draggingId !== null && known.has(draggingId);

  if (draft && !saving && !dragging) {
    if (sameOrder(draft, serverIds)) {
      setDraft(null);
      setSettledKey(null);
    } else if (settledKey === null) {
      setSettledKey(serverKey);
    } else if (settledKey !== serverKey) {
      setDraft(null);
      setSettledKey(null);
    }
  }

  async function persist(ids: string[]) {
    setSettledKey(null);
    queued.current = ids;
    if (inFlight.current) return;

    inFlight.current = true;
    setSaving(true);
    try {
      while (queued.current) {
        const next = queued.current;
        queued.current = null;
        await save(next);
      }
      push({ tone: "success", title: "Order saved" });
    } catch (error) {
      queued.current = null;
      setDraft(null);
      push({
        tone: "error",
        title: "The new order wasn't saved",
        description: error instanceof ApiClientError ? error.message : "Please try again.",
      });
    } finally {
      inFlight.current = false;
      setSaving(false);
      router.refresh();
    }
  }

  /** Moves `id` by `delta` places; returns the new order, or null past an end. */
  function move(id: string, delta: number) {
    const ids = [...orderIds];
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || delta === 0 || to < 0 || to >= ids.length) return null;
    ids.splice(to, 0, ...ids.splice(from, 1));
    setDraft(ids);
    void persist(ids);
    return ids;
  }

  /** `Reorder.Group`'s onReorder: follows the pointer. The drop is what saves. */
  function reorder(ids: string[]) {
    latestOrder.current = ids;
    setDraft(ids);
  }

  function dragStart(id: string) {
    dragStartOrder.current = orderIds;
    latestOrder.current = orderIds;
    setDraggingId(id);
  }

  /** Saves where it was dropped; returns the new order, or null if unmoved. */
  function dragEnd() {
    setDraggingId(null);
    const ids = latestOrder.current;
    if (sameOrder(ids, dragStartOrder.current)) return null;
    void persist(ids);
    return ids;
  }

  return { orderIds, draggingId, move, reorder, dragStart, dragEnd };
}
