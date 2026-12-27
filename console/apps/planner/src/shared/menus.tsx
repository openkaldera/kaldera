import { MoreHorizontal, Settings2 } from "lucide-react";
import { buttonClass, Menu, type MenuItem } from "@openkaldera/ui";
import { usePT } from "./text";

/** How a view is grouped, ordered or layered: chosen now and then, so behind one button. */
export function DisplayMenu({ items }: { items: MenuItem[] }) {
  const t = usePT();
  return (
    <Menu label={t("displayMenu")} items={items} className={buttonClass("ghost", "sm")}>
      <Settings2 aria-hidden className="size-4" />
      {t("displayMenu")}
    </Menu>
  );
}

/** The rare actions of a page, beside its main one. */
export function MoreMenu({ items }: { items: MenuItem[] }) {
  const t = usePT();
  if (items.length === 0) return null;
  return (
    <Menu label={t("moreActions")} items={items} className={buttonClass("ghost", "sm", true)}>
      <MoreHorizontal aria-hidden className="size-4" />
    </Menu>
  );
}
