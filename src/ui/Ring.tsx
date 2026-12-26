export function MiniRing({ value, size = 30, label }: { value: number; size?: number; label?: string }) {
  const r = 11, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} style={{ flex: 'none' }}>
      <circle cx="15" cy="15" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3.5" />
      <circle cx="15" cy="15" r={r} fill="none" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" transform="rotate(-90 15 15)"
        strokeDasharray={c} style={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(1, value))), transition: 'stroke-dashoffset var(--draw)', opacity: value > 0 ? 1 : 0 }} />
    </svg>
  );
}
