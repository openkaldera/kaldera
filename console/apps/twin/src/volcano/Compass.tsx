/** A north arrow that turns with the view. */
export function Compass({ azimuth, x, y, label }: { azimuth: number; x: number; y: number; label: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${-azimuth})`} aria-hidden>
      <circle r={20} fill="var(--c-surface)" stroke="var(--c-line)" />
      <path d="M0 -15L5 3L0 0L-5 3Z" fill="var(--c-bad)" />
      <path d="M0 15L5 -3L0 0L-5 -3Z" fill="var(--c-fg-muted)" />
      <text y={-24} textAnchor="middle" className="fill-fg text-[length:var(--vt-fs,12px)] font-semibold" transform={`rotate(${azimuth} 0 -28)`}>{label}</text>
    </g>
  );
}
