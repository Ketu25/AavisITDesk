"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, Reorder, useDragControls } from "motion/react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Switch } from "@/components/ui/field";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { Icons } from "@/components/shell/icons";
import { api, ApiClientError } from "@/lib/api";
import { transition } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { Department } from "@/lib/database.types";
import { StaggerChildren } from "@/components/motion";
import { DragHandle, MoveButton, type ArrowKey } from "./order-controls";
import { useSavedOrder } from "./use-saved-order";

export type DepartmentMember = { id: string; full_name: string };

export type DepartmentUsage = {
  people: number;
  tickets: number;
  /** Capped on the server — `people` carries the true total. */
  members: DepartmentMember[];
};

type Usage = Record<string, DepartmentUsage>;

const EMPTY: DepartmentUsage = { people: 0, tickets: 0, members: [] };

export function DepartmentsAdmin({
  departments,
  usage,
}: {
  departments: Department[];
  usage: Usage;
}) {
  const router = useRouter();
  const { push } = useToast();

  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);

  const [announcement, setAnnouncement] = useState("");

  const byId = new Map(departments.map((department) => [department.id, department]));
  const order = useSavedOrder(
    departments.map((department) => department.id),
    departments.map((department) => `${department.id}:${department.sort_order}`).join("|"),
    (ids) => api("/api/admin/departments/order", { method: "PUT", json: { ids } }),
  );
  const ordered = order.orderIds
    .map((id) => byId.get(id))
    .filter((department) => department !== undefined);

  /** Says where a move landed. False when nothing moved. */
  function announce(department: Department, ids: string[] | null) {
    if (!ids) return false;
    setAnnouncement(
      `${department.name} moved to position ${ids.indexOf(department.id) + 1} of ${ids.length}.`,
    );
    return true;
  }

  /** Cards per row right now, so ↑ and ↓ on a handle move a card a whole row. */
  function columns() {
    if (!grid.current) return 1;
    const template = getComputedStyle(grid.current).gridTemplateColumns;
    return template === "none" ? 1 : template.split(" ").length;
  }

  async function act(key: string, run: () => Promise<unknown>, success: string) {
    setBusy(key);
    try {
      await run();
      push({ tone: "success", title: success });
      router.refresh();
    } catch (error) {
      push({
        tone: "error",
        title: "That didn't work",
        description: error instanceof ApiClientError ? error.message : "Please try again.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <StaggerChildren className="space-y-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!newName.trim()) return;
          act(
            "create",
            async () => {
              await api("/api/admin/departments", {
                method: "POST",
                json: { name: newName.trim() },
              });
              setNewName("");
            },
            "Department added at the end — move it where it belongs",
          );
        }}
        className="card flex gap-2 p-2.5"
      >
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Add a department — e.g. Regulatory Affairs"
          className="flex-1"
        />
        <Button
          type="submit"
          variant="primary"
          icon={<Icons.plus className="size-3.5" />}
          loading={busy === "create"}
          disabled={!newName.trim()}
        >
          Add
        </Button>
      </form>

      {departments.length === 0 ? (
        <div className="card overflow-hidden">
          <EmptyState
            icon={<Icons.building />}
            title="No departments yet"
            description="Add the first one above. Every ticket is tagged with a department, so this is worth getting right early."
          />
        </div>
      ) : (
        <div>
          <p className="sr-only" aria-live="polite">
            {announcement}
          </p>
          {/* Wraps across rows, so motion reorders on both axes: a card can be
              dragged to a slot beside, above or below it.

              Three across waits for xl: the sidebar arrives at lg and takes
              15.5rem, which left a third column too narrow for the handle,
              the position and a name to share a line. */}
          <Reorder.Group
            as="div"
            ref={grid}
            values={order.orderIds}
            onReorder={order.reorder}
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          >
            <AnimatePresence initial={false}>
              {ordered.map((department, index) => (
                <DepartmentCard
                  key={department.id}
                  department={department}
                  use={usage[department.id] ?? EMPTY}
                  position={index + 1}
                  total={ordered.length}
                  busy={busy}
                  editing={editing === department.id}
                  onEdit={() => setEditing(department.id)}
                  onEditDone={() => setEditing(null)}
                  onAct={act}
                  onMove={(delta) => announce(department, order.move(department.id, delta))}
                  columns={columns}
                  dragging={order.draggingId === department.id}
                  onDragStart={() => order.dragStart(department.id)}
                  onDragEnd={() => announce(department, order.dragEnd())}
                />
              ))}
            </AnimatePresence>
          </Reorder.Group>
        </div>
      )}

      <p className="text-[0.75rem] leading-relaxed text-ink-faint">
        Departments are offered in this order wherever one is picked — drag a card by its handle,
        or use the arrows, to change it. A retired department disappears from new-ticket routing
        and from the invite form, but keeps its place, and every existing ticket keeps its tag so
        reporting stays accurate.
      </p>
    </StaggerChildren>
  );
}

function DepartmentCard({
  department,
  use,
  position,
  total,
  busy,
  editing,
  onEdit,
  onEditDone,
  onAct,
  onMove,
  columns,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  department: Department;
  use: DepartmentUsage;
  position: number;
  total: number;
  busy: string | null;
  editing: boolean;
  onEdit: () => void;
  onEditDone: () => void;
  onAct: (key: string, run: () => Promise<unknown>, success: string) => Promise<void>;
  onMove: (delta: number) => boolean;
  columns: () => number;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const [draft, setDraft] = useState(department.name);
  const controls = useDragControls();
  const isFirst = position === 1;
  const isLast = position === total;

  // ← and → step through the order; ↑ and ↓ jump a row, which is one step
  // when the grid has collapsed to a single column.
  function onArrow(key: ArrowKey) {
    const row = columns();
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[key];
    return onMove(delta);
  }

  const inUse = use.people > 0 || use.tickets > 0;
  const retired = !department.is_active;
  const overflow = use.people - use.members.length;

  const items: MenuItem[] = [
    {
      label: "Rename",
      onSelect: () => {
        setDraft(department.name);
        onEdit();
      },
    },
    { separator: true },
    {
      label: "Remove permanently",
      danger: true,
      // A department still referenced by people or tickets cannot be deleted
      // without orphaning that history, so the menu says why rather than
      // failing at the API.
      disabled: inUse || busy === `delete-${department.id}`,
      hint: inUse
        ? "Still referenced by people or tickets — retire it instead."
        : "There is nothing referencing this department.",
      onSelect: () =>
        onAct(
          `delete-${department.id}`,
          () => api(`/api/admin/departments/${department.id}`, { method: "DELETE" }),
          "Department removed",
        ),
    },
  ];

  return (
    <Reorder.Item
      as="div"
      value={department.id}
      dragListener={false}
      dragControls={controls}
      layout="position"
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      initial={{ opacity: 0, y: 6 }}
      // The stagger belongs to the entrance alone; set on the item it would
      // also hold back every layout move while a card is being dragged.
      animate={{
        opacity: 1,
        y: 0,
        transition: { ...transition.fast, delay: Math.min(position - 1, 8) * 0.03 },
      }}
      exit={{ opacity: 0, transition: transition.fast }}
      whileDrag={{ scale: 1.01, boxShadow: "var(--shadow-lg)" }}
      className={cn(
        "card group relative flex flex-col overflow-hidden",
        // Cards are see-through in dark mode, which on the one being carried
        // leaves two cards' text on top of each other.
        dragging && "bg-canvas-raised",
      )}
    >
      {/*
        Hover shading, not a moving glyph.

        The previous version slid oversized initials a few pixels on hover,
        which read as a layout wobble rather than as shading — at 68px the
        movement was large enough to notice against otherwise still cards.
        This is a radial bloom anchored in the top-right corner instead:
        invisible at rest, easing up under the pointer. Nothing translates, so
        nothing can wobble.

        The colour is --shimmer, the token the app already uses for a sheen,
        so it is light falling across the card in dark mode and ink pooling in
        the corner in light — theme-correct in both without a second value, and
        with no hue, which stays reserved for the SLA reading.
      */}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0",
          "opacity-0 transition-opacity duration-300 ease-[var(--ease-standard)]",
          "group-hover:opacity-100 group-focus-within:opacity-100",
        )}
        style={{
          background:
            "radial-gradient(9rem 7rem at 100% 0%, var(--shimmer), transparent 72%)",
        }}
      />

      <div className="relative flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <DragHandle
            label={`Reorder ${department.name}, position ${position} of ${total}. Drag, or press the arrow keys.`}
            controls={controls}
            onArrow={onArrow}
            className="-ml-1.5 mt-0.5"
          />
          {editing ? (
            <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!draft.trim()) return;
              onAct(
                `rename-${department.id}`,
                async () => {
                  await api(`/api/admin/departments/${department.id}`, {
                    method: "PATCH",
                    json: { name: draft.trim() },
                  });
                  onEditDone();
                },
                "Renamed",
              );
            }}
              className="flex min-w-0 flex-1 gap-2"
            >
              <Input
                value={draft}
                autoFocus
                aria-label={`Rename ${department.name}`}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && onEditDone()}
              />
              <Button
                type="submit"
                size="sm"
                variant="primary"
                loading={busy === `rename-${department.id}`}
                disabled={!draft.trim()}
              >
                Save
              </Button>
            </form>
          ) : (
            // Wraps rather than truncates: with the handle and the position
            // beside it, a name like "Information Technology" no longer fits
            // one line of a phone or a three-up card, and a clipped name is
            // the one thing on the card an admin needs to read in full.
            <h3 className="min-w-0 flex-1 break-words pt-[5px] text-[0.9375rem] font-semibold tracking-tight text-ink">
              <span className="tabular mr-1.5 font-normal text-ink-faint">{position}.</span>
              {department.name}
            </h3>
          )}

          {/* Anchored here rather than floating on the old band, so it keeps
              its place while the name swaps into a rename field. */}
          <div className="flex flex-none items-center gap-1">
            {!editing && (
              <Badge tone={retired ? "slate" : "emerald"}>
                {retired ? "Retired" : "Active"}
              </Badge>
            )}
            <Menu items={items} label={`Actions for ${department.name}`}>
              <Icons.more className="size-4" />
            </Menu>
          </div>
        </div>

        <dl className="flex items-center gap-4">
          <Stat label={use.people === 1 ? "person" : "people"} value={use.people} />
          <Stat label={use.tickets === 1 ? "ticket" : "tickets"} value={use.tickets} />
        </dl>

        {use.members.length > 0 ? (
          <div className="flex items-center gap-2">
            <div className="flex -space-x-1">
              {use.members.map((member) => (
                <Avatar
                  key={member.id}
                  name={member.full_name}
                  id={member.id}
                  size="sm"
                  className="ring-2 ring-[var(--canvas-raised)]"
                />
              ))}
            </div>
            {overflow > 0 && (
              <span className="tabular text-[0.6875rem] text-ink-faint">+{overflow}</span>
            )}
          </div>
        ) : (
          <p className="text-[0.75rem] text-ink-faint">Nobody assigned yet</p>
        )}
      </div>

      <div className="flex items-center gap-3 border-t border-line px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <Switch
            label={department.is_active ? "Active" : "Retired"}
            hint={department.is_active ? "Offered on new tickets" : "Hidden from new tickets"}
            checked={department.is_active}
            disabled={busy === `toggle-${department.id}`}
            onChange={(value) =>
              onAct(
                `toggle-${department.id}`,
                () =>
                  api(`/api/admin/departments/${department.id}`, {
                    method: "PATCH",
                    json: { is_active: value },
                  }),
                value ? "Department reactivated" : "Department retired",
              )
            }
          />
        </div>
        {/* Earlier and later follow the reading order, which runs across the
            grid on wider screens and straight down on a phone — so the arrows
            point the way the card will actually travel. Lined up with the
            toggle rather than centred on the label and hint beneath it. */}
        <div className="-mr-1.5 -mt-[3px] flex flex-none items-center gap-0.5 self-start border-l border-line pl-2">
          <MoveButton
            label={`Move ${department.name} earlier`}
            disabled={isFirst}
            onClick={() => onMove(-1)}
          >
            <Icons.chevronUp className="size-4 sm:hidden" />
            <Icons.chevronLeft className="hidden size-4 sm:block" />
          </MoveButton>
          <MoveButton
            label={`Move ${department.name} later`}
            disabled={isLast}
            onClick={() => onMove(1)}
          >
            <Icons.chevronDown className="size-4 sm:hidden" />
            <Icons.chevronRight className="hidden size-4 sm:block" />
          </MoveButton>
        </div>
      </div>
    </Reorder.Item>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="sr-only">{label}</dt>
      <dd className="tabular text-[1.0625rem] font-semibold leading-none text-ink">{value}</dd>
      <span aria-hidden className="text-[0.75rem] text-ink-faint">
        {label}
      </span>
    </div>
  );
}
