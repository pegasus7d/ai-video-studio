import * as Primitive from "@radix-ui/react-dropdown-menu";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * The menu primitive, wrapped the way `select.tsx` wraps Radix's select.
 *
 * Hand-rolled, this was a div with a useState: no outside click, no Escape, no
 * keyboard, no focus return, and it appeared and vanished with no animation at
 * all. Radix brings all of that, and the entrance below is what makes it feel
 * like a menu rather than a repaint.
 */
export const DropdownMenu = Primitive.Root;
export const DropdownMenuTrigger = Primitive.Trigger;

export function DropdownMenuContent({
  className, sideOffset = 4, ...props
}: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        className={cn(
          "z-50 min-w-40 overflow-hidden rounded-xl border border-border bg-card py-1 shadow-xl",
          // Radix sets data-state and data-side; the keyframes live in index.css
          // next to the rest of the motion, and are dropped under
          // prefers-reduced-motion with everything else.
          "origin-[var(--radix-dropdown-menu-content-transform-origin)]",
          "data-[state=open]:animate-menu-in data-[state=closed]:animate-menu-out",
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}

export function DropdownMenuItem({
  className, ...props
}: ComponentProps<typeof Primitive.Item>) {
  return (
    <Primitive.Item
      className={cn(
        "flex cursor-pointer select-none items-center gap-2 px-3 py-1.5 text-[13px]",
        "outline-none transition-colors focus:bg-muted data-[highlighted]:bg-muted",
        className,
      )}
      {...props}
    />
  );
}
