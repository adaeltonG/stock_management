/** Three stacked shelves: the app's mark. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="4" fill="var(--color-brand-700)" />
      <rect x="6" y="6.5" width="12" height="2.5" rx="0.6" fill="#fff" />
      <rect x="6" y="10.75" width="8" height="2.5" rx="0.6" fill="#fff" opacity="0.85" />
      <rect x="6" y="15" width="10" height="2.5" rx="0.6" fill="#fff" opacity="0.7" />
    </svg>
  );
}
