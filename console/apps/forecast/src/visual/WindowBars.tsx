import type { Fit, StoredFit } from "../api/schemas";
import { num, short, tickLabel, timeTicks, useFT, useWidth } from "../shared/frame";

export const METHOD_COLOR: Record<string, string> = { linear: "var(--c-accent)", mle: "var(--c-teal)" };

const ms = (iso: string | null) => (iso ? Date.parse(iso) || 0 : 0);

/** Each method's 95 % window and failure time on one time axis from the end of the data; an open-ended window runs
 * to the edge. */
export function WindowBars({ f }: { f: StoredFit }) {
  const t = useFT();
  const [ref, width] = useWidth<HTMLDivElement>(420);
  const W = Math.max(200, width);
  const from = f.params.end ?? f.created_at;
  const a = Date.parse(from);
  const fits = Object.values(f.result.fits);
  const ok = fits.filter((x) => x.ok);
  const b = Math.max(a + 3600_000, ...ok.flatMap((x) => [ms(x.lo), ms(x.tf), ms(x.hi)]));
  const end = b + (b - a) * (ok.some((x) => !x.hi) ? 0.3 : 0.08);
  const x = (iso: string | null) => (iso ? 4 + ((Date.parse(iso) - a) / (end - a)) * (W - 8) : W - 4);
  const name = (fit: Fit) => t(fit.method === "mle" ? "method_mle" : "method_linear");
  return (
    <div ref={ref} className="flex min-w-0 flex-col gap-3">
      {fits.map((fit) => {
        const cover = f.result.skill[fit.method]?.coverage;
        const color = METHOD_COLOR[fit.method] ?? "var(--c-info)";
        return (
          <div key={fit.method}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-xs text-fg-muted">{name(fit)}</span>
              {fit.ok && cover != null && <span className="text-xs text-fg-muted">{t("coverageShort", { pct: num(cover * 100) })}</span>}
            </div>
            {fit.ok ? (
              <>
                <p className="flex flex-wrap items-baseline gap-x-3">
                  <span className="type-figure text-base text-fg">{short(fit.tf)}</span>
                  <span className="text-xs text-fg-muted">{t("windowText", { lo: short(fit.lo), hi: fit.hi ? short(fit.hi) : t("openEnded") })}</span>
                </p>
                <svg width={W} height={18} role="img" aria-label={t("windowLabel", { method: fit.method, lo: short(fit.lo), hi: fit.hi ? short(fit.hi) : t("openEnded"), tf: short(fit.tf) })} className="mt-1 block">
                  <line x1={4} x2={W - 4} y1={9} y2={9} stroke="var(--c-line)" strokeWidth={1} />
                  <rect x={x(fit.lo)} y={4} width={Math.max(2, x(fit.hi) - x(fit.lo))} height={10} rx={2} fill={color} opacity={0.25} />
                  {!fit.hi && <path d={`M${W - 10},5 L${W - 4},9 L${W - 10},13`} fill="none" stroke={color} strokeWidth={1.5} />}
                  <line x1={x(fit.tf)} x2={x(fit.tf)} y1={1} y2={17} stroke={color} strokeWidth={2.5} />
                </svg>
              </>
            ) : (
              <p className="text-sm text-fg-muted">{fit.reason || t("fitNotOk")}</p>
            )}
          </div>
        );
      })}
      {ok.length > 0 && (
        <svg width={W} height={18} aria-hidden className="-mt-2 block">
          {timeTicks(a / 1000, end / 1000, Math.max(2, Math.floor(W / 120))).map((v) => (
            <text key={v} x={Math.max(34, Math.min(W - 34, x(new Date(v * 1000).toISOString())))} y={13} fontSize={12} textAnchor="middle" fill="var(--c-fg-muted)">
              {tickLabel(v, (end - a) / 1000)}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}
