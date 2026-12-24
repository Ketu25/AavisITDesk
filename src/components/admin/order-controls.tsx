"use client";

import type { DragControls } from "motion/react";
import { Icons } from "@/components/shell/icons";
import { cn } from "@/lib/utils";

export type ArrowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

/**
 * The only place a drag starts. Cards are full of inputs, switches and menus,
 * so dragging from anywhere would pick a card up whenever someone selected
 * text or opened a dropdown.
 */
export function DragHandle({
  label,
  controls,
  onArrow,
  className,
}: {
  label: string;
  controls: DragControls;
  /** Returns true when the key moved something; otherwise it scrolls as usual. */
  onArrow: (key: ArrowKey) => boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title="Drag to reorder"
      onPointerDown={(event) => {
        event.preventDefault();
        controls.start(event);
      }}
      onKeyDown={(event) => {
        if (
          (event.key === "ArrowUp" ||
            event.key === "ArrowDown" ||
            event.key === "ArrowLeft" ||
            event.key === "ArrowRight") &&
          onArrow(event.key)
        ) {
          event.preventDefault();
        }
      }}
      style={{ touchAction: "none" }}
      className={cn(
        "tap-safe flex size-7 flex-none cursor-grab items-center justify-center",
        "rounded-lg text-ink-faint transition-colors duration-150",
        "hover:bg-surface-hover hover:text-ink active:cursor-grabbing",
        className,
      )}
    >
      <Icons.grip className="size-4" />
    </button>
  );
}

/**
 * aria-disabled rather than disabled: moving an item to the end would
 * otherwise disable the very button holding focus, and the browser drops focus
 * to the page — a keyboard user would lose their place after every boundary
 * move.
 */
export function MoveButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-disabled={disabled}
      onClick={() => {
        if (!disabled) onClick();
      }}
      className={cn(
        "tap-safe flex size-7 items-center justify-center rounded-lg text-ink-faint",
        "transition-colors duration-150",
        disabled ? "cursor-default opacity-35" : "hover:bg-surface-hover hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}
