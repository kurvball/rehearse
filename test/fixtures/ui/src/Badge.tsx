export function Badge({ label, tone = 'plain' }: { label: string; tone?: 'plain' | 'warning' }) {
  return (
    <span role="status" aria-label={`${label} (${tone})`}>
      {tone === 'warning' ? '⚠ ' : ''}
      {label}
    </span>
  );
}
