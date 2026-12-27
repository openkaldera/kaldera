import { SlidersHorizontal } from "lucide-react";
import { buttonClass, Menu, type MenuItem } from "@openkaldera/ui";
import { useTT } from "./condition";

/** What a drawing shows, in one menu beside its title. */
export function DisplayMenu({ items }: { items: MenuItem[] }) {
  const t = useTT();
  return (
    <Menu label={t("display")} items={items} className={buttonClass("ghost", "sm")}>
      <SlidersHorizontal aria-hidden className="size-4" />
      <span className="max-sm:hidden">{t("display")}</span>
    </Menu>
  );
}
