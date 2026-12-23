/**
 * Submit rules shared by every request that moves money.
 *
 * - One request per scope at a time. The lock is set synchronously, so a second tap in the
 *   same frame is blocked before React re-renders a disabled button.
 * - When the server may or may not have accepted a request, the scope stays locked. Nothing
 *   here resubmits; only `allowNewAttempt()` (an explicit user decision) unlocks it.
 * - State lives outside React, so leaving and reopening a screen does not drop the lock.
 */
export type TransactionStatus = 'idle' | 'submitting' | 'uncertain';

export type TransactionOutcome =
  | { status: 'success'; result: any; key: string }
  | { status: 'rejected'; result: any; key: string }
  | { status: 'uncertain'; result: any; key: string }
  | { status: 'blocked'; reason: 'submitting' | 'uncertain'; result?: undefined; key: string };

export type SubmitOptions = {
  /** What the user is submitting, without one-time codes. Same details keep the same key. */
  details: unknown;
  send: (key: string) => Promise<any>;
  isSuccess?: (response: any) => boolean;
  keyPrefix?: string;
};

export function newTransactionKey(prefix = 'app'): string {
  const random = () => Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${random()}${random()}`;
}

/** True when a mutating request may have reached the server without a definite answer. */
export function isUncertainError(error: any): boolean {
  return error?.kind === 'uncertain';
}

const defaultIsSuccess = (response: any) => Boolean(response?.success);

export class TransactionController {
  private status: TransactionStatus = 'idle';
  private key = '';
  private fingerprint = '';
  /** The current key was already sent once with an unknown result. */
  private keyMayBeUsed = false;
  private listeners = new Set<() => void>();
  startedAt = 0;

  getStatus = (): TransactionStatus => this.status;
  getKey = (): string => this.key;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private setStatus(next: TransactionStatus) {
    if (this.status === next) return;
    this.status = next;
    this.listeners.forEach(listener => listener());
  }

  private clearKey() {
    this.key = '';
    this.fingerprint = '';
    this.keyMayBeUsed = false;
  }

  async submit({
    details,
    send,
    isSuccess = defaultIsSuccess,
    keyPrefix,
  }: SubmitOptions): Promise<TransactionOutcome> {
    if (this.status !== 'idle') {
      return { status: 'blocked', reason: this.status, key: this.key };
    }

    const fingerprint = JSON.stringify(details ?? null);
    if (!this.key || this.fingerprint !== fingerprint) {
      this.key = newTransactionKey(keyPrefix);
      this.fingerprint = fingerprint;
      this.keyMayBeUsed = false;
    }
    const key = this.key;
    this.startedAt = Date.now();
    this.setStatus('submitting');

    let result: any;
    let uncertain = false;
    let success = false;
    try {
      result = await send(key);
      success = isSuccess(result);
    } catch (error: any) {
      result = error;
      uncertain = isUncertainError(error);
    }
    // Some callers turn a thrown API error into a returned value.
    if (!success && isUncertainError(result)) uncertain = true;
    // A conflict on a key that was already sent can mean the first attempt went through.
    if (!success && this.keyMayBeUsed && result?.httpStatus === 409) uncertain = true;

    if (uncertain) {
      this.keyMayBeUsed = true;
      this.setStatus('uncertain');
      return { status: 'uncertain', result, key };
    }
    // A rejected retry says nothing about an earlier unknown attempt, so that key is kept.
    if (success || !this.keyMayBeUsed) this.clearKey();
    this.setStatus('idle');
    return { status: success ? 'success' : 'rejected', result, key };
  }

  /** The transaction was found: the next submit is a new one. */
  resolve() {
    if (this.status !== 'uncertain') return;
    this.clearKey();
    this.setStatus('idle');
  }

  /** The user decided to try again. Unchanged details reuse the same key. */
  allowNewAttempt() {
    if (this.status !== 'uncertain') return;
    this.setStatus('idle');
  }
}

const controllers = new Map<string, TransactionController>();

export function getTransaction(scope: string): TransactionController {
  let controller = controllers.get(scope);
  if (!controller) {
    controller = new TransactionController();
    controllers.set(scope, controller);
  }
  return controller;
}

/** Called on logout so one account's unconfirmed transaction never locks another account. */
export function resetTransactions() {
  controllers.forEach(controller => {
    controller.resolve();
  });
  controllers.clear();
}
