import { Alert } from 'react-native';
import {
  getTransaction,
  type SubmitOptions,
  type TransactionOutcome,
} from './transactionCore';
import { describeRow, lookUpTransaction, type StatusCheck } from './statusChecks';

export type RunTransactionOptions = SubmitOptions & {
  /** Transactions sharing a scope lock each other, e.g. `spot-order`. */
  scope: string;
  /** Lower-case noun for messages, e.g. "order" or "withdrawal". */
  label: string;
  /** Existing read-only endpoints. Omit when the app has none for this transaction. */
  check?: StatusCheck;
  /** Server ids already held, by row field name, e.g. `{ quote_id }`. */
  ids?: Record<string, string>;
  /** The transaction was found after all; refresh lists and clear the form here. */
  onConfirmed?: () => void;
};

/** iOS drops an alert that is presented while a sheet or spinner modal is closing. */
const MODAL_CLOSE_MS = 600;

type DialogOptions = Omit<RunTransactionOptions, keyof SubmitOptions>;

function confirmNewAttempt({ scope, label }: DialogOptions) {
  Alert.alert(
    `Try the ${label} again?`,
    `If the first ${label} did go through, trying again could create a second one.`,
    [
      { text: 'Keep waiting', style: 'cancel' },
      {
        text: 'Allow another try',
        style: 'destructive',
        onPress: () => getTransaction(scope).allowNewAttempt(),
      },
    ],
  );
}

function finish(options: DialogOptions) {
  const transaction = getTransaction(options.scope);
  if (transaction.getStatus() !== 'uncertain') return;
  transaction.resolve();
  options.onConfirmed?.();
}

async function checkStatus(options: DialogOptions) {
  const { scope, label, check, ids } = options;
  const transaction = getTransaction(scope);
  if (transaction.getStatus() !== 'uncertain') return;

  if (!check) {
    Alert.alert(
      `Check your ${label}`,
      `Please check your balance and history to see whether the ${label} went through.`,
      [
        { text: 'Later', style: 'cancel' },
        { text: 'It went through', onPress: () => finish(options) },
        { text: "It didn't", onPress: () => confirmNewAttempt(options) },
      ],
    );
    return;
  }

  let lookup;
  try {
    lookup = await lookUpTransaction(check, transaction.getKey(), ids);
  } catch {
    Alert.alert(
      "Couldn't check the status",
      `We still don't know whether the ${label} went through. Check your connection and try again.`,
      [
        { text: 'Later', style: 'cancel' },
        { text: 'Check again', onPress: () => void checkStatus(options) },
      ],
    );
    return;
  }
  // Logout or another dialog may have settled it while the lookup was running.
  if (transaction.getStatus() !== 'uncertain') return;

  if (lookup.match) {
    const found = describeRow(lookup.match);
    finish(options);
    // The record may itself be failed or cancelled, so show it instead of claiming success.
    Alert.alert(`We found your ${label}`, found || undefined);
    return;
  }

  const recent = lookup.recent.map(row => `• ${describeRow(row)}`).join('\n');
  Alert.alert(
    `Is your ${label} listed?`,
    [
      recent ? `Most recent records:\n${recent}` : 'No recent records were returned.',
      lookup.incomplete ? 'Some records could not be loaded.' : '',
      'A new record can take a few minutes to appear.',
    ]
      .filter(Boolean)
      .join('\n\n'),
    [
      { text: 'Later', style: 'cancel' },
      { text: "Yes, it's there", onPress: () => finish(options) },
      { text: "No, it isn't", onPress: () => confirmNewAttempt(options) },
    ],
  );
}

function showUncertain(options: DialogOptions, delay = 0) {
  setTimeout(() => {
    if (getTransaction(options.scope).getStatus() !== 'uncertain') return;
    Alert.alert(
      "We couldn't confirm this yet",
      `Your ${options.label} may have gone through. Please check its status before trying again.`,
      [
        { text: 'Later', style: 'cancel' },
        { text: 'Check status', onPress: () => void checkStatus(options) },
      ],
    );
  }, delay);
}

/** The server gave a definite answer, so `outcome.result` can be handled as usual. */
export function isSettled(outcome: TransactionOutcome): boolean {
  return outcome.status === 'success' || outcome.status === 'rejected';
}

/**
 * Submit a money-moving request once. Callers handle `success` and `rejected`; `uncertain`
 * and `blocked` need no message because the status dialog is shown here.
 */
export async function runTransaction(
  options: RunTransactionOptions,
): Promise<TransactionOutcome> {
  const outcome = await getTransaction(options.scope).submit(options);
  if (outcome.status === 'uncertain') {
    showUncertain(options, MODAL_CLOSE_MS);
  } else if (outcome.status === 'blocked' && outcome.reason === 'uncertain') {
    showUncertain(options);
  }
  return outcome;
}
