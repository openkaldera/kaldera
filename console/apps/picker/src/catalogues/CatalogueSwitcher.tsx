/** The catalogue switcher: a small button showing where the page works, tinted when not on main, opening the choice. */
import { useRef, useState, type KeyboardEvent } from "react";
import clsx from "clsx";
import { Link } from "react-router";
import { Check, ChevronDown, FlaskConical, Globe, GraduationCap, Landmark, type LucideIcon } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { Badge, ListFilter, textMatches, type Tone } from "@openkaldera/ui";
import { MAIN, type Catalogue, type CatalogueKind, type CatalogueRights } from "../api/catalogues";
import { pickerMessages } from "../messages";
import { Popover } from "../shared/Popover";
import { useAppBase, type CurrentCatalogue } from "./useCurrentCatalogue";

type T = ReturnType<typeof useT<keyof (typeof pickerMessages)["en"]>>;

export const KIND_ICON: Record<CatalogueKind, LucideIcon> = { official: Landmark, research: FlaskConical, training: GraduationCap, external: Globe };
const KIND_TONE: Record<CatalogueKind, Tone> = { official: "info", research: "neutral", training: "warn", external: "ok" };

export function catalogueName(t: T, c: Pick<Catalogue, "id" | "display_name">): string {
  return c.id === MAIN ? t("officialName") : c.display_name || c.id;
}

/** An external catalogue's badge names its agency: "External · REGIONAL". */
export function KindBadge({ kind, agency }: { kind: CatalogueKind; agency?: string | null }) {
  const t = useT(pickerMessages);
  const Icon = KIND_ICON[kind];
  return (
    <Badge tone={KIND_TONE[kind]}>
      <Icon aria-hidden className="size-3.5" />
      {kind === "external" && agency ? `${t("kind_external")} · ${agency}` : t(`kind_${kind}`)}
    </Badge>
  );
}

export function rightsText(t: T, r: CatalogueRights): { text: string; tone: Tone } {
  if (r.review) return { text: t("rightsReview"), tone: "ok" };
  if (r.pick) return { text: t("rightsPick"), tone: "ok" };
  if (r.read) return { text: t("rightsRead"), tone: "neutral" };
  return { text: t("rightsNone"), tone: "bad" };
}

export function RightsBadge({ rights }: { rights: CatalogueRights }) {
  const t = useT(pickerMessages);
  const r = rightsText(t, rights);
  return <Badge tone={r.tone}>{r.text}</Badge>;
}

function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const at = radios.indexOf(document.activeElement as HTMLElement);
  radios[(at + step + radios.length) % radios.length]?.focus();
}

/** placement: "above" in the picker's status bar, "below" in a page header. */
export function CatalogueSwitcher({ current, placement = "below" }: { current: CurrentCatalogue; placement?: "above" | "below" }) {
  const t = useT(pickerMessages);
  const base = useAppBase();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const { catalogue: c, rights } = current;
  const list = current.list.some((x) => x.id === c.id) ? current.list : [...current.list, c];
  const onMain = c.id === MAIN;
  const name = catalogueName(t, c);
  const kind = t(`kind_${c.kind}`);
  const label = t("catalogueButton", { name, kind: kind.toLowerCase() });
  const Icon = KIND_ICON[c.kind];
  const found = list.filter((x) => !search.trim() || textMatches(search, `${catalogueName(t, x)} ${x.id} ${t(`kind_${x.kind}`)}`));
  const close = () => {
    setOpen(false);
    setSearch("");
  };
  const choose = (id: string) => {
    close();
    if (id !== c.id) current.setCatalogue(id);
  };
  return (
    <span className="relative inline-flex">
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => (open ? close() : setOpen(true))}
        className={clsx(
          "inline-flex max-w-[16rem] items-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors",
          placement === "above" ? "h-7" : "h-[var(--d-control)]",
          onMain ? "bg-tonal text-fg-muted hover:bg-tonal-hover hover:text-fg" : "bg-warn-soft text-warn hover:text-fg",
        )}
      >
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">{onMain ? name : `${name} · ${kind.toLowerCase()}`}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-70" />
      </button>
      <Popover open={open} onClose={close} anchor={button} placement={placement} label={t("catalogueSwitch")} className="flex w-72 flex-col gap-1.5 p-1.5">
        <ListFilter count={list.length} value={search} onChange={setSearch} label={t("findCatalogue")} className="w-full shrink-0" />
        <div role="radiogroup" aria-label={t("catalogueSwitch")} onKeyDown={moveFocus} className={clsx("flex flex-col gap-0.5 overflow-y-auto", list.length > 7 && "h-72")}>
          {found.map((x) => {
            const on = x.id === c.id;
            const XIcon = KIND_ICON[x.kind];
            return (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on || (!found.some((y) => y.id === c.id) && x === found[0]) ? 0 : -1}
                {...(on ? { "data-autofocus": true } : {})}
                onClick={() => choose(x.id)}
                className={clsx("flex min-h-9 w-full shrink-0 items-center gap-2.5 rounded-md px-2.5 py-1 text-start text-sm text-fg focus-visible:-outline-offset-2", on ? "bg-accent-soft font-semibold" : "hover:bg-surface-2")}
              >
                <XIcon aria-hidden className={clsx("size-4 shrink-0", on ? "text-accent" : "text-fg-muted")} />
                <span title={catalogueName(t, x)} className="min-w-0 flex-1 truncate">{catalogueName(t, x)}</span>
                {x.archived_at ? <Badge tone="warn">{t("archivedBadge")}</Badge> : !on && x.id !== MAIN && <span className="shrink-0 text-xs text-fg-muted">{t(`kind_${x.kind}`)}</span>}
                {on && <Check aria-hidden className="size-4 shrink-0 text-accent" />}
              </button>
            );
          })}
          {found.length === 0 && <p role="status" className="px-2.5 py-2 text-sm text-fg-muted">{t("noCatalogueMatch", { q: search.trim() })}</p>}
        </div>
        <div className="border-t border-line px-2.5 pb-1 pt-2 text-xs text-fg-muted">
          {!onMain && <p className="mb-1.5">{t("bannerBody")}</p>}
          <div className="flex items-center justify-between gap-3">
            <span>{rightsText(t, rights).text}</span>
            <Link to={`${base}/catalogues`} onClick={close} className="shrink-0 font-medium text-link hover:underline">
              {t("manageCatalogues")}
            </Link>
          </div>
        </div>
      </Popover>
    </span>
  );
}
