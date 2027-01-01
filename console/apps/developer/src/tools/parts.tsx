import { useId, type ReactNode } from "react";
import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";

export const statusClass = (status: number) => (status > 0 && status < 400 ? "bg-ok-soft text-ok" : status > 0 && status < 500 ? "bg-warn-soft text-warn" : "bg-bad-soft text-bad");

/** A row that opens to show its detail below it. */
export function OpenRow({ open, onToggle, summary, children }: { open: boolean; onToggle: () => void; summary: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <li>
      <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle} className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-start text-sm hover:bg-surface-2">
        <ChevronRight aria-hidden className={clsx("size-4 shrink-0 text-fg-subtle", open && "rotate-90")} />
        {summary}
      </button>
      {open && <div id={id} className="flex flex-col gap-4 border-t border-line bg-surface-2/50 px-4 py-4 sm:ps-11">{children}</div>}
    </li>
  );
}
