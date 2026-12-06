import { cn } from "@/lib/utils";

/**
 * The product's mark: a film frame with a play triangle — what this makes, in
 * sixteen pixels.
 *
 * The same geometry as `public/favicon.svg`, deliberately written twice: the tab
 * icon is a file the browser fetches before any JavaScript runs, and this is a
 * component React renders. `logo.test.tsx` reads the favicon off disk and asserts
 * the two still agree, so the duplication cannot quietly drift.
 *
 * It takes `currentColor`, so it is the colour of whatever text it sits beside
 * rather than a hard-coded purple that only works on one theme.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      data-logo=""
      aria-hidden="true"
      viewBox="0 0 32 32"
      className={cn("h-[18px] w-[18px]", className)}
    >
      <rect
        x="6" y="8" width="20" height="16" rx="2.5"
        fill="none" stroke="currentColor" strokeWidth="2"
      />
      <path d="M14 13.2 L20.2 16 L14 18.8 Z" fill="currentColor" />
    </svg>
  );
}
