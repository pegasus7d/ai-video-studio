import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "w-full resize-none rounded-lg border border-border bg-card px-3 py-2.5 text-sm",
        "placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary",
        "disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
