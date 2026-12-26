/** The one-row toolbar of a chart pane: what does not fit moves into a "More" button, least used first. */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { fieldClass, IconButton } from "@openkaldera/ui";
import { pickerMessages } from "../messages";
import { Popover } from "../shared/Popover";
import { toolsToHide } from "./toolbarFit";

export type MoreContext = { button: HTMLButtonElement | null; close: () => void };

export type Tool = {
  id: string;
  row: ReactNode;
  /** The lowest leaves the row first; a tool without a rank always stays. */
  rank?: number;
  /** Set against the pane's right edge, with the others marked so. */
  end?: boolean;
  /** Its natural width in pixels, for a tool that narrows once nothing else can leave. */
  narrows?: number;
  /** Its form in the More panel; without one it is simply left out. */
  more?: (ctx: MoreContext) => ReactNode;
};

const px = (v: string) => parseFloat(v) || 0;

export function Toolbar({ tools }: { tools: Tool[] }) {
  const t = useT(pickerMessages);
  const row = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const widths = useRef(new Map<string, number>());
  const [hidden, setHidden] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  const fit = useRef(() => {});
  fit.current = () => {
    const el = row.current;
    if (!el || el.clientWidth === 0) return;
    for (const x of el.querySelectorAll<HTMLElement>("[data-tool]")) widths.current.set(x.dataset.tool!, x.offsetWidth);
    const css = getComputedStyle(el);
    const next = toolsToHide(
      tools.map((x) => ({ id: x.id, rank: x.rank, end: x.end, listed: !!x.more, width: x.narrows ?? widths.current.get(x.id) ?? 0 })),
      { room: el.clientWidth - px(css.paddingLeft) - px(css.paddingRight), gap: px(css.columnGap), more: button.current?.offsetWidth || px(css.getPropertyValue("--d-icon")) * 16 },
    );
    if (next.join() !== hidden.join()) setHidden(next);
  };
  useLayoutEffect(() => fit.current());
  useLayoutEffect(() => {
    if (!row.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => fit.current());
    ro.observe(row.current);
    return () => ro.disconnect();
  }, []);

  const shown = tools.filter((x) => !hidden.includes(x.id));
  const listed = tools.filter((x) => x.more && hidden.includes(x.id));
  const place = (x: Tool) => (
    <span key={x.id} data-tool={x.id} style={x.narrows ? { flexBasis: x.narrows } : undefined} className={clsx("flex items-center", x.narrows ? "min-w-16 shrink" : "shrink-0")}>
      {x.row}
    </span>
  );
  return (
    <div ref={row} className="flex shrink-0 items-center gap-x-[var(--d-gap-s)] border-b border-line px-[var(--d-pad)] py-1">
      {shown.filter((x) => !x.end).map(place)}
      <span className="ms-auto flex shrink-0 items-center">
        {shown.filter((x) => x.end).map(place)}
        {listed.length > 0 && <IconButton ref={button} label={t("moreTools")} icon={MoreHorizontal} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} />}
      </span>
      <Popover open={open && listed.length > 0} onClose={close} anchor={button} label={t("moreTools")} className="flex max-h-[70dvh] w-64 max-w-[calc(100vw-1rem)] flex-col overflow-y-auto p-1">
        {listed.map((x) => (
          <div key={x.id}>{x.more!({ button: button.current, close })}</div>
        ))}
      </Popover>
    </div>
  );
}

export function ToolSelect({ label, value, options, onChange }: { label: string; value: string | number; options: { value: string | number; label: string }[]; onChange: (v: string) => void }) {
  return (
    <select aria-label={label} className={clsx(fieldClass, "shrink-0")} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

/** A labelled control in the More panel. */
export function MoreField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 px-2.5 py-1 text-sm text-fg">
      <span aria-hidden>{label}</span>
      {children}
    </div>
  );
}

/** An action in the More panel: its icon, its name and its key. The panel stays open, so zoom and amplitude can be pressed again. */
export function MoreAction({ label, shortcut, icon: Icon, onClick, className }: { label: string; shortcut?: string; icon: LucideIcon; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} className={clsx("flex min-h-8 w-full items-center gap-2.5 rounded-md px-2.5 py-1 text-start text-sm text-fg hover:bg-surface-2", className)}>
      <Icon aria-hidden className="size-4 shrink-0 text-fg-muted" />
      <span className="min-w-0 flex-1">{label}</span>
      {shortcut && <span aria-hidden className="shrink-0 text-xs text-fg-muted">{shortcut}</span>}
    </button>
  );
}

/** One or more icon buttons that leave the row together and are listed by name in the More panel. */
export function actionTool(id: string, rank: number, actions: { label: string; shortcut?: string; icon: LucideIcon; onClick: () => void; closes?: boolean }[]): Tool {
  return {
    id,
    rank,
    end: true,
    row: actions.map((a) => <IconButton key={a.label} label={a.label} shortcut={a.shortcut} icon={a.icon} onClick={a.onClick} />),
    more: ({ close }) =>
      actions.map((a) => (
        <MoreAction
          key={a.label}
          label={a.label}
          shortcut={a.shortcut}
          icon={a.icon}
          onClick={() => {
            if (a.closes) close();
            a.onClick();
          }}
        />
      )),
  };
}

/** A select that moves, with its name, into the More panel. */
export function selectTool(id: string, rank: number, name: string, select: Parameters<typeof ToolSelect>[0]): Tool {
  return { id, rank, row: <ToolSelect {...select} />, more: () => <MoreField label={name}><ToolSelect {...select} /></MoreField> };
}
