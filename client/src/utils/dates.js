export function formatDateTime(isoOrDate) {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatDeadline(isoOrDate, now = new Date()) {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  const diffMs = d.getTime() - now.getTime();
  if (diffMs <= 0) return `Expired (${formatDateTime(d)})`;
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(hours / 24);
  if (days >= 1) return `in ${days}d ${hours % 24}h (${formatDateTime(d)})`;
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  return `in ${hours}h ${mins}m (${formatDateTime(d)})`;
}
