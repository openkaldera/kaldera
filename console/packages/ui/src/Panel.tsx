import { clsx } from "clsx";
import type { ReactNode } from "react";
import { FigureButton } from "./figure/FigureButton";
import { unpadded } from "./primitives/unpadded";

/** One part of a dense page: a small title over content that sets its own padding. */
export function Panel({ title, actions, children, className }: { title: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section data-flush={unpadded(className)} className={clsx("min-w-0 rounded-xl bg-surface", className)}>
      <header className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-3 px-4 pt-1.5">
        <h2 className="min-w-0 flex-[1_1_10rem] break-words text-sm font-semibold text-fg">{title}</h2>
        <div data-figure-actions className="flex items-center gap-2 empty:hidden">
          {actions}
          <FigureButton title={title} />
        </div>
      </header>
      {children}
    </section>
  );
}
