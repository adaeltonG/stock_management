/** Three stacked shelves: the app's mark. `onDark` is the white version for the green sidebar. */
export function Mark({ className, onDark }: { className?: string; onDark?: boolean }) {
  const tile = onDark ? "#ffffff" : "var(--color-brand-700)";
  const bar = onDark ? "var(--color-brand-800)" : "#fff";
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="4" fill={tile} />
      <rect x="6" y="6.5" width="12" height="2.5" rx="0.6" fill={bar} />
      <rect x="6" y="10.75" width="8" height="2.5" rx="0.6" fill={bar} opacity="0.85" />
      <rect x="6" y="15" width="10" height="2.5" rx="0.6" fill={bar} opacity="0.7" />
    </svg>
  );
}
