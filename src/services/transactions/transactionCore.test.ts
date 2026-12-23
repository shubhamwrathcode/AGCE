import { describe, expect, it, jest } from '@jest/globals';
import {
  getTransaction,
  resetTransactions,
  TransactionController,
} from './transactionCore';
import { lookUpTransaction } from './statusChecks';

jest.mock('../../appOperation', () => ({ appOperation: { customer: {}, get: jest.fn() } }));

const timeout = { kind: 'uncertain', message: 'Request timed out' };

function deferred() {
  let resolve!: (value: any) => void;
  const promise = new Promise<any>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('TransactionController', () => {
  it('sends one request for a double tap', async () => {
    const transaction = new TransactionController();
    const pending = deferred();
    const send = jest.fn(() => pending.promise);
    const first = transaction.submit({ details: { amount: 1 }, send });
    const second = await transaction.submit({ details: { amount: 1 }, send });

    expect(second).toMatchObject({ status: 'blocked', reason: 'submitting' });
    pending.resolve({ success: true });
    expect((await first).status).toBe('success');
    expect(send).toHaveBeenCalledTimes(1);
    expect(transaction.getStatus()).toBe('idle');
  });

  it('locks after an unknown result and never resubmits by itself', async () => {
    const transaction = new TransactionController();
    const send = jest.fn<any>().mockRejectedValue(timeout);
    expect((await transaction.submit({ details: 1, send })).status).toBe('uncertain');
    // Different details must not get around the lock.
    expect(await transaction.submit({ details: 2, send })).toMatchObject({
      status: 'blocked',
      reason: 'uncertain',
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('treats a returned unknown error like a thrown one', async () => {
    const transaction = new TransactionController();
    const outcome = await transaction.submit({
      details: 1,
      send: async () => ({ success: false, ...timeout }),
    });
    expect(outcome.status).toBe('uncertain');
  });

  it('reuses the key for an allowed retry and changes it when details change', async () => {
    const transaction = new TransactionController();
    const keys: string[] = [];
    const send = (key: string) => {
      keys.push(key);
      return Promise.reject(timeout);
    };
    await transaction.submit({ details: { amount: 1 }, send });
    transaction.allowNewAttempt();
    await transaction.submit({ details: { amount: 1 }, send });
    transaction.allowNewAttempt();
    await transaction.submit({ details: { amount: 2 }, send });
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('keeps the key when a retry of an unknown attempt is rejected or cancelled', async () => {
    const transaction = new TransactionController();
    const first = await transaction.submit({ details: 1, send: () => Promise.reject(timeout) });
    transaction.allowNewAttempt();
    const cancelled = await transaction.submit({
      details: 1,
      send: () => Promise.reject(new Error('PASSKEY_CANCELLED')),
    });
    const third = await transaction.submit({ details: 1, send: async () => ({ success: true }) });
    const next = await transaction.submit({ details: 1, send: async () => ({ success: true }) });
    expect(cancelled.status).toBe('rejected');
    expect(third.key).toBe(first.key);
    expect(next.key).not.toBe(first.key);
  });

  it('unlocks with a new key after a definite rejection', async () => {
    const transaction = new TransactionController();
    const send = jest.fn<any>().mockRejectedValue({ kind: 'rejected', httpStatus: 400 });
    const first = await transaction.submit({ details: 1, send });
    const second = await transaction.submit({ details: 1, send });
    expect([first.status, second.status]).toEqual(['rejected', 'rejected']);
    expect(second.key).not.toBe(first.key);
  });

  it('treats a conflict on an already sent key as unknown', async () => {
    const transaction = new TransactionController();
    const conflict = { kind: 'rejected', httpStatus: 409 };
    expect(
      (await transaction.submit({ details: 1, send: () => Promise.reject(conflict) })).status,
    ).toBe('rejected');
    await transaction.submit({ details: 1, send: () => Promise.reject(timeout) });
    transaction.allowNewAttempt();
    expect(
      (await transaction.submit({ details: 1, send: () => Promise.reject(conflict) })).status,
    ).toBe('uncertain');
  });

  it('gives the next account a clean state after logout', async () => {
    await getTransaction('order').submit({ details: 1, send: () => Promise.reject(timeout) });
    resetTransactions();
    expect(getTransaction('order').getStatus()).toBe('idle');
  });
});

describe('lookUpTransaction', () => {
  const rows = [
    { client_order_id: 'other', amount: 5, created_at: 1700000000000 },
    { client_order_id: 'mine', amount: 5, created_at: 1700000001000 },
  ];

  it('matches our own key', async () => {
    const found = await lookUpTransaction(() => [Promise.resolve({ success: true, data: { items: rows } })], 'mine');
    expect(found.match).toBe(rows[1]);
  });

  it('never matches on the amount and lists recent rows instead', async () => {
    const found = await lookUpTransaction(() => [Promise.resolve({ data: rows })], 'missing');
    expect(found.match).toBeNull();
    expect(found.recent).toEqual([rows[1], rows[0]]);
  });

  it('reports partial and total lookup failures', async () => {
    const offline = () => Promise.reject(new Error('offline'));
    const partial = await lookUpTransaction(() => [Promise.resolve({ data: rows }), offline()], 'x');
    expect(partial.incomplete).toBe(true);
    await expect(lookUpTransaction(() => [offline()], 'x')).rejects.toThrow();
  });
});
