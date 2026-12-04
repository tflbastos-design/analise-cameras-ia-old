import { createHash } from 'node:crypto';

export const INGEST_RATE_LIMIT_WINDOW_SECONDS = 60;

export type RateLimitInput = {
  _bucket: string;
  _limit: number;
  _window_seconds: number;
};

export type RateLimitHit = (input: RateLimitInput) => Promise<boolean>;

export function positiveLimit(value: string | undefined, fallback: number) {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function clientIp(headers: Headers) {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || headers.get('x-real-ip')?.trim() || 'unknown';
}

export function ipRateLimitBucket(headers: Headers) {
  const hash = createHash('sha256').update(clientIp(headers)).digest('hex');
  return `ingest-ip:${hash}`;
}

export async function checkIngestRateLimit(
  headers: Headers,
  perIpLimit: number,
  globalLimit: number,
  hit: RateLimitHit,
) {
  async function attempt(bucket: string, limit: number) {
    try {
      return await hit({
        _bucket: bucket,
        _limit: limit,
        _window_seconds: INGEST_RATE_LIMIT_WINDOW_SECONDS,
      });
    } catch (error) {
      console.error('Presence rate limit check failed; allowing ingestion', error);
      return null;
    }
  }

  const ipAllowed = await attempt(ipRateLimitBucket(headers), perIpLimit);
  if (ipAllowed === false) return false;

  const globalAllowed = await attempt('ingest-global', globalLimit);
  return globalAllowed !== false;
}
