import type { ReactNode } from "react";
import { Card } from "@openkaldera/ui";

/** A card beside the page's lead that takes the lead's height and scrolls within it; below it, it is as tall as it needs. */
export function SideCard({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0 xl:relative">
      <Card className="xl:absolute xl:inset-0 xl:overflow-y-auto">{children}</Card>
    </div>
  );
}
