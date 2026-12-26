import type { ReactNode } from "react";
import { Check } from "lucide-react";

export function ChipGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span aria-hidden className="w-24 text-xs font-medium text-fg-muted">
        {label}
      </span>
      {children}
    </div>
  );
}

export function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-accent ${on ? "bg-accent-soft font-medium text-fg" : "bg-tonal text-fg-muted hover:bg-tonal-hover hover:text-fg"}`}
    >
      {on && <Check aria-hidden className="size-3" />}
      {children}
    </button>
  );
}
