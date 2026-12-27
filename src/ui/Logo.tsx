/** Star dart, the mark of Log/Plan: a folded ship that leaves three lines behind, like the lines of a plan. */
export function Logo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ flex: 'none' }}>
      <defs><linearGradient id="lg-b" x2=".3" y2="1"><stop stopColor="#1A1450" /><stop offset="1" stopColor="#02030C" /></linearGradient>
        <linearGradient id="lg-t" gradientUnits="userSpaceOnUse" x1="14" y1="86" x2="46" y2="54"><stop stopColor="#7B5CFF" stopOpacity=".1" /><stop offset=".6" stopColor="#7B5CFF" /><stop offset="1" stopColor="#5CE1E6" /></linearGradient></defs>
      <rect width="100" height="100" rx="26" fill="url(#lg-b)" />
      <path d="M18 82L38 62M30 88L46 72M12 70L28 54" stroke="url(#lg-t)" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M84 16L26 44L46 54Z" fill="#FFFFFF" /><path d="M84 16L56 74L46 54Z" fill="#5CE1E6" /><path d="M84 16L46 54L42 66L53 61Z" fill="#7B5CFF" /><path d="M84 16L46 54L53 61Z" fill="#8EA3D6" />
    </svg>
  );
}
