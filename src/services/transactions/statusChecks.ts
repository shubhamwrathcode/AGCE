import { appOperation } from '../../appOperation';
import { CUSTOMER_TYPE } from '../../appOperation/types';

/**
 * Read-only lookups for a transaction whose result is unknown. Only endpoints the app already
 * uses are called. A row counts as a match only when it carries our own key or a server id we
 * hold; amounts and times are shown to the user but never used to decide.
 */
export type StatusCheck = () => Promise<any>[];

export type StatusLookup = {
  match: any | null;
  recent: any[];
  /** Some lookups failed, so "not listed" is even weaker evidence. */
  incomplete: boolean;
};

const KEY_FIELDS = [
  'client_order_id',
  'clientOrderId',
  'idempotency_key',
  'idempotencyKey',
];
const TIME_FIELDS = [
  'created_at',
  'createdAt',
  'executed_at',
  'timestamp',
  'time',
  'date',
  'updatedAt',
  'updated_at',
];

export function extractRows(payload: any, depth = 0): any[] {
  if (Array.isArray(payload)) {
    return payload.filter(row => row && typeof row === 'object');
  }
  if (!payload || typeof payload !== 'object' || depth > 3) return [];
  return Object.values(payload).reduce<any[]>((rows, value) => {
    if (value && typeof value === 'object') rows.push(...extractRows(value, depth + 1));
    return rows;
  }, []);
}

export function rowTime(row: any): number {
  for (const field of TIME_FIELDS) {
    const value = row?.[field];
    if (value == null || value === '') continue;
    const numeric = Number(value);
    const parsed = Number.isFinite(numeric)
      ? numeric < 1e12
        ? numeric * 1000
        : numeric
      : Date.parse(String(value));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

const readValue = (row: any, fields: string[]): string => {
  for (const field of fields) {
    const raw = row?.[field]?.$numberDecimal ?? row?.[field];
    if ((typeof raw === 'string' && raw.trim()) || typeof raw === 'number') return String(raw);
  }
  return '';
};

export function describeRow(row: any): string {
  const time = rowTime(row);
  return [
    readValue(row, ['side', 'type', 'transaction_type']),
    readValue(row, ['quantity', 'amount', 'investAmount', 'crypto_amount', 'you_spend']),
    readValue(row, [
      'symbol',
      'pair',
      'coinName',
      'short_name',
      'currency',
      'asset',
      'base_asset',
      'base_currency',
    ]),
    readValue(row, ['status_label', 'status', 'state']),
    time ? new Date(time).toLocaleString() : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export async function lookUpTransaction(
  check: StatusCheck,
  key: string,
  ids: Record<string, string> = {},
): Promise<StatusLookup> {
  const settled = await Promise.all(
    check().map(request =>
      request.then(
        response => (response?.success === false ? null : response),
        () => null,
      ),
    ),
  );
  const answered = settled.filter(Boolean);
  if (!answered.length) throw new Error('Status is not available right now.');

  const rows = answered.reduce<any[]>(
    (all, response) => all.concat(extractRows(response?.data ?? response)),
    [],
  );
  const idEntries = Object.entries(ids).filter(([, value]) => Boolean(value));
  const match =
    rows.find(
      row =>
        (key && KEY_FIELDS.some(field => String(row?.[field] ?? '') === key)) ||
        idEntries.some(([field, value]) => String(row?.[field] ?? '') === String(value)),
    ) ?? null;
  const recent = rows
    .filter(row => describeRow(row))
    .sort((a, b) => rowTime(b) - rowTime(a))
    .slice(0, 3);
  return { match, recent, incomplete: answered.length < settled.length };
}

const api = () => appOperation.customer;

export const statusChecks = {
  spotOrder: () => [
    api().spot_me_orders_open({ page: 1, page_size: 20 }),
    api().past_orders({ page: 1, page_size: 20 } as any),
  ],
  marginOrder: () => [
    api().margin_open_orders({ page: 1, limit: 20 }),
    api().margin_order_history({ page: 1, limit: 20 }),
  ],
  crossOrder: () => [
    api().crossOpenOrders({ page: 1, limit: 20 }),
    api().crossOrderHistory({ page: 1, limit: 20 }),
  ],
  futuresOrder: () => [
    api().futuresOpenOrders({ limit: 20 }),
    api().futuresOrderHistory({ limit: 20 }),
  ],
  optionsOrder: () => [
    api().optionsOpenOrders({ page: 1, limit: 20 }),
    api().optionsOrderHistory({ page: 1, limit: 20 }),
  ],
  cryptoWithdrawal: () => [api().get_wallet_withdrawals_v1({ skip: 0, limit: 20 })],
  internalWithdrawal: () => [
    api().get_wallet_withdrawals_v1({ skip: 0, limit: 20 }),
    api().interal_wallet_history(0, 20),
  ],
  fiatWithdrawal: () => [api().fiat_withdrawals_list('page=1&limit=20')],
  fiatConvert: () => [api().fiat_convert_trades('page=1&limit=20&status=EXECUTED')],
  otcQuote: () => [
    appOperation.get('otc/trades', { page: 1, limit: 20 }, undefined, CUSTOMER_TYPE),
  ],
  otcTrade: () => [
    appOperation.get('otc-trade/requests', undefined, undefined, CUSTOMER_TYPE),
  ],
  walletHistory: () => [api().wallet_history(0, 20)],
  walletDeposits: () => [api().wallet_deposits({ skip: 0, limit: 20 })],
  walletTransfer: () => [api().interal_wallet_history(0, 20)],
  crossTransfer: () => [
    api().interal_wallet_history(0, 20),
    api().crossTransferHistory({ page: 1, limit: 20 }),
  ],
  marginBorrow: () => [api().marginBorrowHistory({ page: 1, limit: 20 } as any)],
  marginRepay: () => [api().marginRepayHistory({ page: 1, limit: 20 } as any)],
  crossBorrow: () => [api().crossBorrowHistory({ page: 1, limit: 20 })],
  crossRepay: () => [api().crossRepayHistory({ page: 1, limit: 20 })],
  staking: () => [api().Staking_MyPositions(1, 20)],
} satisfies Record<string, StatusCheck>;
