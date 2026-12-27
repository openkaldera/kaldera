import { clsx } from "clsx";
import { Link } from "react-router";
import { usePageTitle } from "../pageTitle";
import { AlertTriangle, CheckCircle2, ChevronRight, Info, Search, XCircle } from "lucide-react";
import { useId, useState } from "react";
import { format } from "@openkaldera/i18n";
import { FigureButton } from "../figure/FigureButton";
import { uiMessages } from "../messages";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Tone } from "./badges";
import { inputClass } from "./Field";
import { unpadded } from "./unpadded";

const TONE_TEXT: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", info: "text-info", neutral: "text-fg" };

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section data-flush={unpadded(className)} className={clsx("min-w-0 rounded-xl bg-surface", className)}>{children}</section>;
}

export function CardHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className={`flex min-h-[var(--d-header)] flex-wrap content-center ${description ? "items-start" : "items-center"} justify-between gap-[var(--d-gap-s)] px-[min(1rem,var(--d-pad))] ${description ? "py-2.5" : "py-[min(0.75rem,var(--d-header-y))]"}`}>
      <div className="min-w-0 flex-[1_1_12rem]">
        <h2 className="type-subheading break-words text-fg">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
      </div>
      <div data-figure-actions className="flex items-center gap-2 empty:hidden">
        {actions}
        <FigureButton title={title} />
      </div>
    </header>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
  meta,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  breadcrumbs?: ReactNode;
  /** Badges and short facts, on a line under the title. */
  meta?: ReactNode;
}) {
  usePageTitle(title);
  return (
    <div className="mb-[var(--d-gap-l)] flex flex-wrap items-end justify-between gap-[var(--d-gap)]">
      <div className={clsx("min-w-0", description ? "flex-[1_1_18rem]" : "flex-[1_1_10rem]")}>
        {breadcrumbs && <div className="type-caption mb-1">{breadcrumbs}</div>}
        <h1 className="type-title break-words text-fg">{title}</h1>
        {meta && <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-fg-muted">{meta}</div>}
        {description && <p className="type-body type-measure mt-1.5 text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A titled panel with an optional description and actions. */
export function Container({
  title,
  description,
  actions,
  children,
  flush,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  className?: string;
}) {
  return (
    <section className={clsx("min-w-0 rounded-xl bg-surface", className)}>
      {(title || actions) && (
        <header className={`flex min-h-[var(--d-header)] flex-wrap items-center justify-between gap-x-[var(--d-gap)] gap-y-2 px-[var(--d-pad)] ${description ? "py-[max(0.625rem,var(--d-header-y))]" : "py-[var(--d-header-y)]"}`}>
          <div className="min-w-0 flex-[1_1_12rem]">
            {title && <h2 className="type-heading break-words text-fg">{title}</h2>}
            {description && <p className="type-caption mt-0.5 text-fg-muted">{description}</p>}
          </div>
          {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-[min(0.5rem,var(--d-gap-s))]">{actions}</div>}
        </header>
      )}
      <div data-flush={flush ? "" : undefined} className={flush ? "" : clsx("px-[var(--d-pad)] pb-[var(--d-pad)]", title || actions ? "pt-1" : "pt-[var(--d-pad)]")}>{children}</div>
    </section>
  );
}

/** Banner for attention items at the top of a page. */
export function Flashbar({ tone, title, children }: { tone: "warn" | "bad" | "info" | "ok"; title: string; children?: ReactNode }) {
  const map = {
    warn: { icon: AlertTriangle, box: "bg-warn-soft", text: "text-warn" },
    bad: { icon: XCircle, box: "bg-bad-soft", text: "text-bad" },
    info: { icon: Info, box: "bg-info-soft", text: "text-info" },
    ok: { icon: CheckCircle2, box: "bg-ok-soft", text: "text-ok" },
  } as const;
  const { icon: Icon, box, text } = map[tone];
  return (
    <div role="status" className={clsx("flex items-start gap-3 rounded-lg px-[min(1rem,var(--d-pad))] py-[min(0.75rem,var(--d-pad))]", box)}>
      <Icon aria-hidden className={clsx("mt-0.5 size-4 shrink-0", text)} />
      <div className="min-w-0 flex-1">
        <div className="type-subheading text-fg">{title}</div>
        {children && <div className="mt-0.5 text-sm text-fg-muted">{children}</div>}
      </div>
    </div>
  );
}

/** Text filter for lists, with the match count. */
export function FilterBar({
  value,
  onChange,
  placeholder,
  count,
  label,
  actions,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  count: number;
  label: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-[var(--d-gap-s)] px-[var(--d-pad)] py-[min(0.75rem,var(--d-pad))]">
      <div className="relative min-w-[min(100%,12rem)] flex-1 md:max-w-md">
        <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
        <input
          type="search"
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={clsx(inputClass, "ps-9")}
        />
      </div>
      <span aria-live={value ? "polite" : "off"} className="text-sm tabular-nums text-fg-muted">{format(uiMessages, "matches", { count })}</span>
      {actions && <div className="ms-auto flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
  tone,
  icon: Icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  icon?: LucideIcon;
}) {
  return (
    <Card className="p-[min(1rem,var(--d-pad))]">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 text-xs font-medium text-fg-muted">{label}</div>
        {Icon && <Icon aria-hidden className="size-4 shrink-0 text-fg-subtle" />}
      </div>
      <div className={clsx("type-figure mt-2 min-w-0 break-words text-[1.75rem] leading-9", TONE_TEXT[tone ?? "neutral"])}>
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-fg-muted">{hint}</div>}
    </Card>
  );
}

export type Figure = { label: string; value: ReactNode; unit?: string; /** Uncertainty, age or place: what the number needs to be trusted. */ hint?: ReactNode; tone?: Tone; href?: string; /** The one the page is about: larger. */ lead?: boolean };

/** The few figures a page is read for, on one surface. More than four belong in the sections they describe. */
export function FigureStrip({ items, label }: { items: Figure[]; label?: string }) {
  return (
    <Card className="@container px-[min(1rem,var(--d-pad))] py-3">
      <dl aria-label={label} className="grid grid-cols-2 gap-x-6 gap-y-4 @md:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] @2xl:flex @2xl:items-start @2xl:gap-x-10">
        {items.map((f) => (
          <div key={f.label} className={clsx("min-w-0", f.lead && "col-span-2 @md:col-span-1 @2xl:me-4")}>
            <dt className="text-xs font-medium text-fg-muted">
              {f.href ? <Link to={f.href} className="hover:text-fg hover:underline">{f.label}</Link> : f.label}
            </dt>
            <dd className="mt-0.5 min-w-0">
              <span className={clsx("type-figure break-words", f.lead ? "text-3xl leading-9" : "text-xl leading-9", TONE_TEXT[f.tone ?? "neutral"])}>{f.value}</span>
              {f.unit && <span className="text-sm text-fg-muted"> {f.unit}</span>}
              {f.hint && <span className="block text-xs text-fg-muted">{f.hint}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const FOLD_KEY = "kal.ui.folds.v1";

function readFolds(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(FOLD_KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

export const storedFold = (key: string): boolean | undefined => readFolds()[key];

export function storeFold(key: string, open: boolean) {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify({ ...readFolds(), [key]: open }));
  } catch {
    // private mode: the fold lasts for the page only
  }
}

/** Whether a foldable section is open, remembered in localStorage under `key` (not remembered without one). */
export function useFold(key: string | undefined, defaultOpen: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => (key ? (storedFold(key) ?? defaultOpen) : defaultOpen));
  const set = (next: boolean) => {
    setOpen(next);
    if (key) storeFold(key, next);
  };
  return [open, set];
}

/**
 * A section of a side panel or dock that folds: a header button (aria-expanded) with the title, an optional summary
 * shown while folded, and actions that stay outside the button. `storageKey` remembers the fold.
 */
export function PanelSection({
  title,
  summary,
  actions,
  storageKey,
  defaultOpen = true,
  flush,
  keepSummary,
  children,
}: {
  title: string;
  summary?: ReactNode;
  /** Show the summary while open too, when the body does not repeat it. */
  keepSummary?: boolean;
  actions?: ReactNode;
  storageKey?: string;
  defaultOpen?: boolean;
  flush?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useFold(storageKey, defaultOpen);
  const id = useId();
  return (
    <div data-figure-root className="border-b border-line last:border-b-0">
      <div className="flex min-h-[var(--d-header)] items-center gap-1 pe-[var(--d-pad)]">
        <h3 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-body`}
            onClick={() => setOpen(!open)}
            className="flex min-h-[var(--d-header)] w-full min-w-0 items-center gap-1.5 ps-[var(--d-pad)] text-start text-xs font-semibold text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2"
          >
            <ChevronRight aria-hidden className={clsx("size-3.5 shrink-0 text-fg-muted transition-transform motion-reduce:transition-none", open && "rotate-90")} />
            <span className="truncate">{title}</span>
            {(!open || keepSummary) && summary && <span className="ms-auto min-w-0 truncate ps-2 font-normal tabular-nums text-fg-muted">{summary}</span>}
          </button>
        </h3>
        <div data-figure-actions className="flex shrink-0 items-center gap-1 empty:hidden">
          {actions}
          {open && <FigureButton title={title} size="xs" />}
        </div>
      </div>
      <div id={`${id}-body`} hidden={!open} className={flush ? "" : "px-[var(--d-pad)] pb-[var(--d-pad)]"}>
        {children}
      </div>
    </div>
  );
}
