/**
 * What a failed request tells us.
 * - `rejected`: the server gave a definite "no".
 * - `uncertain`: a request that changes something may or may not have been applied.
 * - `unavailable`: a read failed for a temporary reason (offline, timeout, server error).
 */
export type ApiErrorKind = 'rejected' | 'uncertain' | 'unavailable';

/** Pass no status when there was no usable response (timeout, lost connection, bad body). */
export function classifyFailure(method: string, httpStatus?: number): ApiErrorKind {
  const definite =
    httpStatus !== undefined && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408;
  if (definite) return 'rejected';
  return method.toUpperCase() === 'GET' ? 'unavailable' : 'uncertain';
}
