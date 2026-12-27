import type { ReactNode } from "react";
import { Button } from "@openkaldera/ui";
import { useBT } from "../text";

/** Stays in view under every step: back, what the broadcast reaches so far, and the one next action. */
export function StepBar({ onBack, children, action }: { onBack?: () => void; children: ReactNode; action: ReactNode }) {
  const t = useBT();
  return (
    <div className="sticky bottom-0 z-10 mt-[var(--d-gap)] flex flex-wrap items-center gap-x-6 gap-y-2 rounded-t-xl border border-b-0 border-line bg-surface px-4 py-3 shadow-float">
      {onBack && (
        <Button variant="ghost" onClick={onBack}>
          {t("back")}
        </Button>
      )}
      <div className="min-w-0 flex-1 max-md:order-first max-md:basis-full">{children}</div>
      <div className="ms-auto">{action}</div>
    </div>
  );
}
