import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium",
  {
    variants: {
      variant: {
        default: "border-border bg-muted text-muted-foreground",
        running: "border-primary/40 bg-primary/10 text-primary-ink",
        done: "border-success/40 bg-success/10 text-success",
        failed: "border-destructive/40 bg-destructive/10 text-destructive",
        skipped: "border-border bg-transparent text-muted-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Badge({
  className, variant, ...props
}: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
