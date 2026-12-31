export function formatInr(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function formatDuration(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}
