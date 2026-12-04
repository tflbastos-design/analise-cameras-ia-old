import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  checkIngestRateLimit,
  ipRateLimitBucket,
  positiveLimit,
  type RateLimitHit,
  type RateLimitInput,
} from './rate-limit.server';

const perIp = 120;
const global = 2000;
const ipHash = (ip: string) => createHash('sha256').update(ip).digest('hex');

describe('Limite de ingestão', () => {
  it('usa os limites padrão de 120 por IP e 2000 global em janelas de 60 segundos', async () => {
    const calls: RateLimitInput[] = [];
    const hit: RateLimitHit = async input => {
      calls.push(input);
      return true;
    };
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' });

    expect(await checkIngestRateLimit(headers, perIp, global, hit)).toBe(true);
    expect(calls).toEqual([
      { _bucket: `ingest-ip:${ipHash('203.0.113.9')}`, _limit: 120, _window_seconds: 60 },
      { _bucket: 'ingest-global', _limit: 2000, _window_seconds: 60 },
    ]);
  });

  it('usa x-real-ip como alternativa e unknown quando não há IP', () => {
    expect(ipRateLimitBucket(new Headers({ 'x-real-ip': '198.51.100.4' }))).toBe(`ingest-ip:${ipHash('198.51.100.4')}`);
    expect(ipRateLimitBucket(new Headers())).toBe(`ingest-ip:${ipHash('unknown')}`);
  });

  it('bloqueia no IP sem consultar o contador global', async () => {
    const calls: RateLimitInput[] = [];
    const hit: RateLimitHit = async input => {
      calls.push(input);
      return false;
    };

    expect(await checkIngestRateLimit(new Headers(), perIp, global, hit)).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]?._bucket).toBe(`ingest-ip:${ipHash('unknown')}`);
  });

  it('bloqueia quando o limite global estoura', async () => {
    const hit: RateLimitHit = async input => input._bucket !== 'ingest-global';
    expect(await checkIngestRateLimit(new Headers(), perIp, global, hit)).toBe(false);
  });

  it('falha aberta quando o controle de limite tem erro de infraestrutura', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const hit: RateLimitHit = async () => { throw new Error('indisponível'); };
      expect(await checkIngestRateLimit(new Headers(), perIp, global, hit)).toBe(true);
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
    }
  });

  it('aceita limites personalizados e descarta valores inválidos', () => {
    expect(positiveLimit('30', 120)).toBe(30);
    expect(positiveLimit('0', 120)).toBe(120);
    expect(positiveLimit('abc', 2000)).toBe(2000);
    expect(positiveLimit(undefined, 2000)).toBe(2000);
  });
});
