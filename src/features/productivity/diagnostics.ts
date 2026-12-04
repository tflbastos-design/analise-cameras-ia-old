export const DETECTOR_ONLINE_MS = 60_000;
export function detectorState(lastSampleAt: string | null, checkedAt: string): 'receiving' | 'stale' | 'never' {
  if (!lastSampleAt) return 'never';
  const sample = Date.parse(lastSampleAt);
  const checked = Date.parse(checkedAt);
  if (!Number.isFinite(sample) || !Number.isFinite(checked)) return 'never';
  return checked - sample <= DETECTOR_ONLINE_MS ? 'receiving' : 'stale';
}
