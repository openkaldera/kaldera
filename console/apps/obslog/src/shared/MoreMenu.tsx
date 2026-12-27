import { MoreHorizontal } from "lucide-react";
import { buttonClass, Menu, type MenuItem } from "@openkaldera/ui";
import { useOT } from "../text";

/** The rare actions of a page, beside its main one. */
export function MoreMenu({ items, size = "sm" }: { items: MenuItem[]; size?: "sm" | "md" }) {
  const t = useOT();
  if (items.length === 0) return null;
  return (
    <Menu label={t("moreActions")} items={items} className={buttonClass("ghost", size, true)}>
      <MoreHorizontal aria-hidden className="size-4" />
    </Menu>
  );
}
