/** The aviation colour code and the public alert level, drawn the same way everywhere in the app. */
import { clsx } from "clsx";
import { contrastRatio } from "@openkaldera/ui";
import type { CodeOrNil } from "../model/vona";
import type { PublicLevel } from "../api/platform";
import { useAT } from "../text";

export const CODE_COLOR: Record<CodeOrNil, string> = {
  green: "#2f9e44",
  yellow: "#f2c200",
  orange: "#f76707",
  red: "#e03131",
  unassigned: "#868e96",
  nil: "#868e96",
};

const LEVEL_COLOR: Record<PublicLevel, string> = { normal: "#2f9e44", waspada: "#f2c200", siaga: "#f76707", awas: "#e03131" };

export const onColor = (c: string) => (contrastRatio("#0b0d11", c) > contrastRatio("#ffffff", c) ? "#0b0d11" : "#ffffff");

export function useCodeName() {
  const t = useAT();
  return (c: CodeOrNil) => t(`code_${c}`);
}

export function CodeChip({ code, size = "sm", className }: { code: CodeOrNil; size?: "sm" | "md"; className?: string }) {
  const name = useCodeName();
  const bg = CODE_COLOR[code];
  return (
    <span
      className={clsx("inline-flex items-center justify-center rounded-md font-semibold uppercase tracking-wide", size === "sm" ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm", className)}
      style={{ background: bg, color: onColor(bg) }}
    >
      {name(code)}
    </span>
  );
}

/** The big block on the overview: the code word on its colour. */
export function CodeBlock({ code, caption }: { code: CodeOrNil; caption: string }) {
  const name = useCodeName();
  const bg = CODE_COLOR[code];
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg px-4 py-3" style={{ background: bg, color: onColor(bg) }}>
      <span className="text-xs font-medium">{caption}</span>
      <span className="text-3xl font-bold uppercase leading-tight tracking-wide">{name(code)}</span>
    </div>
  );
}

/** The public alert level in words beside its colour: quieter than the aviation code, which this app decides. */
export function LevelLine({ level, empty }: { level: PublicLevel | null; empty: string }) {
  const t = useAT();
  if (!level) return <span className="text-fg-muted">{empty}</span>;
  return (
    <span className="inline-flex items-center gap-2 font-medium text-fg">
      <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: LEVEL_COLOR[level] }} />
      {t(`level_${level}`)}
    </span>
  );
}
