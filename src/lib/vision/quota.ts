import crypto from 'node:crypto';
import type { VisionTagResult } from '@/lib/vision/schema';

export const DEFAULT_DAILY_MAX = 20;
export const DEFAULT_CLIENT_HOURLY_MAX = 10;
export const DEFAULT_CLIENT_BURST_MAX = 4;

const CACHE_TTL_SECONDS = 24 * 60 * 60;
const MAX_LOCAL_TAG_CACHE = 100;

interface RedisConfig {
  url: string;
  token: string;
}

export interface QuotaConfig {
  dailyMax: number;
  clientHourlyMax: number;
  clientBurstMax: number;
}

const LUA_RESERVE_DAILY = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local maxCap = tonumber(ARGV[1])
if current >= maxCap then
  return {0, current}
end
local nextVal = redis.call('INCR', KEYS[1])
if nextVal == 1 or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
end
if nextVal > maxCap then
  return {0, nextVal}
end
return {1, nextVal}
`.trim();

const LUA_CLIENT_LIMITS = `
local burstKey = KEYS[1]
local hourKey = KEYS[2]
local burstMax = tonumber(ARGV[1])
local hourMax = tonumber(ARGV[2])
local burstTtl = tonumber(ARGV[3])
local hourTtl = tonumber(ARGV[4])

local bCur = tonumber(redis.call('GET', burstKey) or '0')
if bCur >= burstMax then
  return {0, 1, bCur}
end
local hCur = tonumber(redis.call('GET', hourKey) or '0')
if hCur >= hourMax then
  return {0, 2, hCur}
end

local bNext = redis.call('INCR', burstKey)
if bNext == 1 or redis.call('TTL', burstKey) < 0 then
  redis.call('EXPIRE', burstKey, burstTtl)
end
local hNext = redis.call('INCR', hourKey)
if hNext == 1 or redis.call('TTL', hourKey) < 0 then
  redis.call('EXPIRE', hourKey, hourTtl)
end
return {1, 0, bNext}
`.trim();

export function getQuotaConfig(): QuotaConfig {
  const parsePositive = (raw: string | undefined, fallback: number): number => {
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
  };
  return {
    dailyMax: parsePositive(process.env.VISION_DAILY_MAX_REQUESTS, DEFAULT_DAILY_MAX),
    clientHourlyMax: parsePositive(process.env.VISION_CLIENT_MAX_PER_HOUR, DEFAULT_CLIENT_HOURLY_MAX),
    clientBurstMax: parsePositive(process.env.VISION_CLIENT_BURST_MAX, DEFAULT_CLIENT_BURST_MAX),
  };
}

function getDistributedRedisConfig(): RedisConfig | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim() ||
    '';
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim() ||
    '';
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

/**
 * Checks whether quota enforcement is safely available.
 * Never permits in-memory bypass on Vercel deployments.
 */
export function isQuotaEnforcementAvailable(): boolean {
  if (getDistributedRedisConfig()) return true;
  const isVercelDeployment =
    process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
  if (isVercelDeployment) return false;
  if (process.env.VISION_ALLOW_IN_MEMORY_QUOTA === 'true') return true;
  return process.env.NODE_ENV !== 'production';
}

function getUtcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function secondsUntilNextUtcDay(now = new Date()): number {
  const tomorrow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.ceil((tomorrow - now.getTime()) / 1000));
}

export function hashClientIdentifier(rawIp: string): string {
  const salt = process.env.VISION_OWNER_TOKEN?.trim() || 'my-wardrobe-client-salt';
  return crypto.createHash('sha256').update(`${salt}:${rawIp}`).digest('hex').slice(0, 24);
}

export function computeImageFingerprint(bytes: Uint8Array, categoryHint: string | null): string {
  const hash = crypto.createHash('sha256');
  hash.update(bytes);
  hash.update(`|hint:${categoryHint ?? 'none'}`);
  return hash.digest('hex');
}

async function runRedisCommand(
  redis: RedisConfig,
  command: Array<string | number>
): Promise<unknown> {
  const res = await fetch(redis.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${redis.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command.map((part) => String(part))),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    throw new Error(`Distributed quota backend error (${res.status})`);
  }
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (!data || typeof data !== 'object' || data.error) {
    throw new Error(data?.error || 'Malformed distributed quota response');
  }
  return data.result;
}

// Local / test atomic state (never used on Vercel)
const localCounters = new Map<string, { count: number; expiresAt: number }>();
const localTagCache = new Map<string, { tags: VisionTagResult; expiresAt: number }>();
const inFlightRequests = new Map<
  string,
  Promise<{ tags: VisionTagResult; provider: 'gemini' | 'groq' }>
>();

function localIncrWithExpiry(key: string, ttlSeconds: number): number {
  const now = Date.now();
  const existing = localCounters.get(key);
  if (!existing || existing.expiresAt <= now) {
    localCounters.set(key, { count: 1, expiresAt: now + ttlSeconds * 1000 });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

function localGetCounter(key: string): number {
  const now = Date.now();
  const existing = localCounters.get(key);
  if (!existing || existing.expiresAt <= now) {
    localCounters.delete(key);
    return 0;
  }
  return existing.count;
}

export async function checkAndIncrementClientLimits(clientHash: string): Promise<{
  allowed: boolean;
  retryAfterSeconds?: number;
}> {
  const cfg = getQuotaConfig();
  const now = Date.now();
  const minuteBucket = Math.floor(now / 60000);
  const hourBucket = Math.floor(now / 3600000);
  const burstKey = `mw:vision:burst:${clientHash}:${minuteBucket}`;
  const hourKey = `mw:vision:hour:${clientHash}:${hourBucket}`;

  const redis = getDistributedRedisConfig();
  if (redis) {
    const rawResult = await runRedisCommand(redis, [
      'EVAL',
      LUA_CLIENT_LIMITS,
      2,
      burstKey,
      hourKey,
      cfg.clientBurstMax,
      cfg.clientHourlyMax,
      90,
      3700,
    ]);
    const tuple = Array.isArray(rawResult) ? rawResult : [];
    const allowed = Number(tuple[0] ?? 0) === 1;
    const limitKind = Number(tuple[1] ?? 0);
    if (!allowed) {
      return {
        allowed: false,
        retryAfterSeconds: limitKind === 1 ? 60 : 3600,
      };
    }
    return { allowed: true };
  }

  if (!isQuotaEnforcementAvailable()) {
    throw new Error('QUOTA_UNAVAILABLE');
  }

  const burstCur = localGetCounter(burstKey);
  if (burstCur >= cfg.clientBurstMax) {
    return { allowed: false, retryAfterSeconds: 60 };
  }
  const hourCur = localGetCounter(hourKey);
  if (hourCur >= cfg.clientHourlyMax) {
    return { allowed: false, retryAfterSeconds: 3600 };
  }
  localIncrWithExpiry(burstKey, 90);
  localIncrWithExpiry(hourKey, 3700);
  return { allowed: true };
}

/**
 * Atomically checks and reserves 1 provider attempt against the global daily cap
 * using a Redis Lua EVAL script. Never refunds aborted attempts.
 */
export async function reserveGlobalProviderAttempt(): Promise<{
  allowed: boolean;
  remaining: number;
  used: number;
}> {
  const cfg = getQuotaConfig();
  const now = new Date();
  const dayKey = `mw:vision:daily:${getUtcDayKey(now)}`;
  const ttl = secondsUntilNextUtcDay(now);

  const redis = getDistributedRedisConfig();
  if (redis) {
    const rawResult = await runRedisCommand(redis, [
      'EVAL',
      LUA_RESERVE_DAILY,
      1,
      dayKey,
      cfg.dailyMax,
      ttl,
    ]);
    const tuple = Array.isArray(rawResult) ? rawResult : [];
    const allowed = Number(tuple[0] ?? 0) === 1;
    const used = Number(tuple[1] ?? cfg.dailyMax);
    return {
      allowed,
      remaining: allowed ? Math.max(0, cfg.dailyMax - used) : 0,
      used,
    };
  }

  if (!isQuotaEnforcementAvailable()) {
    throw new Error('QUOTA_UNAVAILABLE');
  }

  const current = localGetCounter(dayKey);
  if (current >= cfg.dailyMax) {
    return { allowed: false, remaining: 0, used: current };
  }
  const nextCount = localIncrWithExpiry(dayKey, ttl);
  if (nextCount > cfg.dailyMax) {
    return { allowed: false, remaining: 0, used: nextCount };
  }
  return {
    allowed: true,
    remaining: Math.max(0, cfg.dailyMax - nextCount),
    used: nextCount,
  };
}

export async function getCachedTagByFingerprint(
  fingerprint: string
): Promise<VisionTagResult | null> {
  const now = Date.now();
  const localHit = localTagCache.get(fingerprint);
  if (localHit) {
    if (localHit.expiresAt > now) {
      return localHit.tags;
    }
    localTagCache.delete(fingerprint);
  }

  const redis = getDistributedRedisConfig();
  if (!redis) return null;

  try {
    const raw = await runRedisCommand(redis, ['GET', `mw:vision:fp:${fingerprint}`]);
    if (typeof raw === 'string' && raw.length > 0) {
      const parsed = JSON.parse(raw) as VisionTagResult;
      setLocalTagCache(fingerprint, parsed);
      return parsed;
    }
  } catch {
    // Non-fatal cache read miss
  }
  return null;
}

function setLocalTagCache(fingerprint: string, tags: VisionTagResult): void {
  if (localTagCache.size >= MAX_LOCAL_TAG_CACHE) {
    const oldestKey = localTagCache.keys().next().value;
    if (oldestKey) localTagCache.delete(oldestKey);
  }
  localTagCache.set(fingerprint, {
    tags,
    expiresAt: Date.now() + CACHE_TTL_SECONDS * 1000,
  });
}

export async function storeTagByFingerprint(
  fingerprint: string,
  tags: VisionTagResult
): Promise<void> {
  setLocalTagCache(fingerprint, tags);
  const redis = getDistributedRedisConfig();
  if (!redis) return;
  try {
    await runRedisCommand(redis, [
      'SET',
      `mw:vision:fp:${fingerprint}`,
      JSON.stringify(tags),
      'EX',
      CACHE_TTL_SECONDS,
    ]);
  } catch {
    // Non-fatal cache write failure
  }
}

async function tryAcquireDistributedInFlightLock(
  redis: RedisConfig,
  fingerprint: string
): Promise<boolean> {
  try {
    const res = await runRedisCommand(redis, [
      'SET',
      `mw:vision:lock:${fingerprint}`,
      '1',
      'NX',
      'EX',
      20,
    ]);
    return res === 'OK';
  } catch {
    return true;
  }
}

async function releaseDistributedInFlightLock(
  redis: RedisConfig,
  fingerprint: string
): Promise<void> {
  try {
    await runRedisCommand(redis, ['DEL', `mw:vision:lock:${fingerprint}`]);
  } catch {
    // TTL auto-expires lock safely
  }
}

export async function coalesceInFlightTagging(
  fingerprint: string,
  fn: () => Promise<{ tags: VisionTagResult; provider: 'gemini' | 'groq' }>
): Promise<{
  result: { tags: VisionTagResult; provider: 'gemini' | 'groq' | 'cache' };
  deduped: boolean;
}> {
  const existing = inFlightRequests.get(fingerprint);
  if (existing) {
    const result = await existing;
    return { result, deduped: true };
  }

  const redis = getDistributedRedisConfig();
  let acquiredDistributedLock = false;

  if (redis) {
    acquiredDistributedLock = await tryAcquireDistributedInFlightLock(redis, fingerprint);
    if (!acquiredDistributedLock) {
      // Another Vercel instance is currently tagging this exact image fingerprint;
      // briefly poll for cached output before falling back to provider execution.
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 350));
        const shared = await getCachedTagByFingerprint(fingerprint);
        if (shared) {
          return { result: { tags: shared, provider: 'cache' }, deduped: true };
        }
      }
    }
  }

  const promise = fn().finally(async () => {
    inFlightRequests.delete(fingerprint);
    if (redis && acquiredDistributedLock) {
      await releaseDistributedInFlightLock(redis, fingerprint);
    }
  });
  inFlightRequests.set(fingerprint, promise);
  const result = await promise;
  return { result, deduped: false };
}

export function resetQuotaStoreForTests(): void {
  localCounters.clear();
  localTagCache.clear();
  inFlightRequests.clear();
}
