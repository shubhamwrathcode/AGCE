import { useCallback, useSyncExternalStore } from 'react';
import { getTransaction } from '../services/transactions/transactionCore';
import {
  runTransaction,
  type RunTransactionOptions,
} from '../services/transactions/runTransaction';

/** Submit state for one scope, independent of the global `auth.isLoading` spinner. */
export function useTransactionSubmit(scope: string) {
  const transaction = getTransaction(scope);
  const status = useSyncExternalStore(transaction.subscribe, transaction.getStatus);
  const submit = useCallback(
    (options: Omit<RunTransactionOptions, 'scope'>) => runTransaction({ ...options, scope }),
    [scope],
  );
  return { submit, isSubmitting: status === 'submitting', isUncertain: status === 'uncertain' };
}
