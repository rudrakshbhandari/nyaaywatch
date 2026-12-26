export const STALE_SNAPSHOT_THRESHOLD_DAYS = 14;

export function toIsoString(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function freshnessDays(sourceSnapshotAt: string, now = new Date()): number {
  const startedAt = new Date(sourceSnapshotAt).getTime();
  const diff = now.getTime() - startedAt;
  return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
}

export function parseNjdgDate(rawDate: string): string {
  const [day, month, year] = rawDate.split("-");
  const isoDate = `${year}-${month}-${day}`;
  const parsed = new Date(isoDate);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== isoDate) {
    throw new Error(`Invalid NJDG source snapshot date: ${rawDate}.`);
  }
  return parsed.toISOString();
}
