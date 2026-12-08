export interface VisionDiagnosticEvent {
  event:
    | 'cache_hit'
    | 'deduped_inflight'
    | 'provider_attempt'
    | 'provider_success'
    | 'provider_failure'
    | 'quota_blocked'
    | 'auth_rejected'
    | 'request_aborted';
  provider?: 'gemini' | 'groq' | 'cache';
  status?: number;
  errorCode?: string;
  remainingDailyQuota?: number;
  latencyMs?: number;
}

/**
 * Emits sanitized operational diagnostics without ever logging image bytes,
 * base64 payloads, API keys, raw IPs, or user garment text.
 */
export function emitVisionDiagnostic(entry: VisionDiagnosticEvent): void {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) return;
  const payload = {
    scope: 'vision-scan',
    ts: new Date().toISOString(),
    ...entry,
  };
  if (entry.event === 'provider_failure' || entry.event === 'quota_blocked') {
    console.warn(JSON.stringify(payload));
  } else {
    console.info(JSON.stringify(payload));
  }
}
