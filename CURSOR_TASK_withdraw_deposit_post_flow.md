# Task: match app (AGCE) "after withdrawal" and "after deposit" flows with the web app

**Source of truth:** web project `arab_global_exchange`. **Target:** this React Native app (`AGCE`).
Make the app behave like the web **after a withdrawal is submitted** and **after a deposit arrives** (post-submit screen, error handling, history list and detail).

Everything else already matches the web closely (coin/network picker, address validation, address book, passkey, 24h limit, deposit address generation). Do not rewrite those.

Web reference code is in `web_reference/` (read only). Section 7 maps each mobile file to its web file.

A ready-made, tested helper is already added: `src/helper/withdrawHistoryMap.js` (port of the web helpers). Use it, do not re-implement it.

---

## 0. Rules

- Web is the reference. Where the app already has something the web does **not** (deposit/withdrawal declarations, "Provide Info" status, internal AGCE-user transfer tab), **keep it unchanged**.
- Keep the existing code style (RBSheet for sheets, `showSuccess` / `showError`, `NavigationService`, `useTheme` colors).
- The address tab and the internal `agce_user` tab share code. Only change the **address** tab behaviour unless a step says otherwise.

---

## 1. What differs today (summary)

| # | Area | Web | App now | Priority |
|---|------|-----|---------|----------|
| T1 | After withdrawal succeeds | Toast, close verify sheets, clear OTP fields, reset form, refetch history, show **Awaiting Approval** popup, then **Recipient Amount** summary | `walletActions.withdrawCoin` shows a toast and calls `NavigationService.goBack()`. Nothing else | High |
| T2 | Withdrawal fails | Per-field error (email / mobile / authenticator / fund password), re-opens verify sheet, passkey + "no method" handling, friendly messages | Only a toast with `err.message`; the response `code` / `failed_method` are lost on the `success:false` path | High |
| T3 | Submit request | `POST /api/v1/wallet/withdrawal`, `chain` sent in canonical form (BEP20 / ERC20 / TRC20 / MATIC / SOL) | `POST api/v1/wallet/withdrawal-request`, raw `network` code | High (verify first) |
| T4 | Withdrawal history | Rows mapped: formatted status, outcome tone, correct stepper (failed / rejected / cancelled / completed), fee, unverified flag, explorer eligibility. `skip/limit` paging, 20 per page | Raw API rows. `verifyWithdraw({})` sends no `skip/limit`, no paging. Detail falls back to generic steps | High |
| T5 | Deposit follow-up | History reloads right after an address is fetched or generated. Detail row order: Status, Date, Deposit wallet, Coin, Amount, Network, Address, TxID | History loads only on mount / pull-to-refresh / deposit detected. Detail has "Deposit Wallet" after Network | Low |
| T6 | Recent withdrawals under the form | Shown | `<WithdrawRecentHistory/>` is commented out in `WithdrawForm.js` (about L2985) | Optional, ask owner |

---

## 2. Tasks

### T1. After a successful withdrawal (address tab)

Web order of events (`useWithdrawPageController.js` about L1511-1530 and `WithdrawPageStep3Overlays.jsx` about L1450-1700):

1. Success toast: `res.data.message || res.message || "Withdrawal submitted"`.
2. Close the verify sheets. Clear email code, mobile code, authenticator code, fund password and their field errors. Clear the "passkey fell back to OTP" flag.
3. Reset the form: amount (and touched flag), address (and touched flag), address validation error and validated key, hide the address-book panel.
4. Refetch withdrawal history (`skip 0, limit 20`) and the withdrawal address history.
5. Open the **Awaiting Approval** popup:
   - Title: `Awaiting Approval`
   - Text: `Your withdrawal request is currently under review and may take up to 12 hours. You can check the status anytime in your withdrawal history.`
   - Button: `OK`
6. `OK` opens the **Recipient Amount** summary:
   - Big line: `{receive} {COIN}`
   - Note: `Please note that you will receive an email once it is completed.`
   - Rows: Address (truncated, with a "save address" action that opens the existing address-book flow), Network, Amount, Receive, Fee
   - Button: `Done`

What to change in the app:

- `src/actions/walletActions.ts` `withdrawCoin` (about L652-706): add a second argument `{ navigateBack = true } = {}`. Call `NavigationService.goBack()` only when `navigateBack` is true. Resolve with the response so the form can continue.
- `src/screens/wallet/Withdrawal/WithdrawForm.js`: both submit paths must run the same post-success logic. They are `submitWithdrawalWithEnabledMethods` (about L1709-1750) and `handleWithdraw` (about L1840-1885, which currently dispatches without awaiting).
  - Address tab: dispatch with `{ navigateBack: false }`, `await` it, then run steps 2-6 above.
  - `agce_user` tab: keep the current behaviour (toast and goBack).
  - Take a snapshot **before** resetting: `{ coin, address, networkLabel, amount, fee, receive = amount - fee }`. The sheets read from the snapshot, not from live state. Fee comes from `parseNum(valueForChain(selectedCurrency, "withdrawal_fee", network), 0)`, the same value `handleWithdraw` already uses.
  - Add two `RBSheet`s (Awaiting Approval, Recipient Amount) following the existing sheet pattern in this file. `Done` closes the sheet and stays on the form (web behaviour).
  - Refetch: `verifyWithdraw({ skip: 0, limit: 20 })` (see T4), `withdrawal_address_history`, the wallet balance, and `withdrawal_24h_usage(coin)`.

### T2. Failed withdrawal

Web logic (`useWithdrawPageController.js` about L1531-1575). The helper `failedWithdrawVerifyField(res)` and `mapWithdrawError(res)` in `withdrawHistoryMap.js` implement it.

- In `withdrawCoin`, reject with an object that keeps `message`, `code` and `failed_method`.
  - HTTP error path: `appOperation` already rejects with `{ code: status, ...parsed }`, so a string `code` from the body wins. Keep that object, do not wrap it in `new Error(...)`.
  - `response.success === false` path (currently `Promise.reject(new Error(response.message))`): reject with `{ message, code: response.code, failed_method: response.failed_method }`.
- In `WithdrawForm.js` catch block:
  - `failedWithdrawVerifyField(err)` gives `email`, `mobile`, `google_authenticator` or `fund_password`. Show the message under that input and re-open the combined verify sheet (`setIsWithdrawVerifyCombinedOpen(true)`). For `fund_password` also set the existing fund-password error state.
  - `err.code === "NO_VERIFICATION_METHOD"`: show the "no verification method" prompt. If the app has none, send the user to the existing Withdrawal Settings screen.
  - `err.code` starting with `PASSKEY_`: reset the OTP-fallback flag and restart the passkey flow (existing `getWithdrawalPasskeyCredential`).
  - Otherwise: toast `err.message || mapWithdrawError(err)`.
- Show **one** toast only. Today the thunk toasts and the form may toast again.

### T3. Request URL and chain code (verify before changing)

- Web: `src/api/services/withdrawService.js` `submitWithdrawal` posts to `/api/v1/wallet/withdrawal`.
- App: `src/appOperation/lib/customer/index.ts` L171-175:
  - `withdraw_currency_v1` posts to `api/v1/wallet/withdrawal-request`.
  - `withdraw_currency` posts to `wallet/withdrawal-request`.
  - `withdrawCoin` silently falls back to the legacy route on 404/405, which can hide a wrong URL.
- **Action:** check the backend route list. If `/api/v1/wallet/withdrawal` is the real route, change `withdraw_currency_v1` to `api/v1/wallet/withdrawal`. If `withdrawal-request` is a real alias, leave it and delete the misleading comment. Do not guess.
- Chain: on the address tab send `chain: canonicalWithdrawalChainForValidateAddress(network)` (already in `helper/walletChainHelpers.js`). The web does this in `submitWithdrawal`. Today the app sends the raw `network` code, e.g. `BSC` instead of `BEP20`. Internal transfers keep their current chain value.
- Body to match the web on the address tab: `coinName`, `withdrawal_address`, `address`, `chain`, `amount` (number), `tokenAssetId`, `idempotency_key`, plus exactly the enabled verification fields (`email_code`, `mobile_code`, `google_authenticator_code`, `fund_password`, or `passkey_credential`). The legacy `handleWithdraw` also sends `usdt_balance` and `email_or_phone`; drop them on the address tab if the backend does not need them.

### T4. Withdrawal history: mapping and paging

Files: `src/actions/walletActions.ts` (`verifyWithdraw`, about L914), `src/screens/wallet/WithdrawalHistory.js`, `src/screens/wallet/WithdrawRecentHistory.js`, `src/screens/wallet/WithdrawalDetailPage.js` (read only, see below).

1. `verifyWithdraw(data)`: call `verify_withdraw({ skip, limit })`, with defaults `skip = 0`, `limit = 20`.
   - Parse with `withdrawalHistoryApiParse(response)` (handles `data`, `data.withdrawals`, `data.rows`, `data.list`, `data.transactions`, `data.data` and `total`).
   - Map every row with `mapWithdrawHistoryRow(row, index)` and dispatch the mapped array. Support appending for later pages (a new reducer action, or local state in the screen like `NewWalletHistory.js` does).
2. `WithdrawalHistory.js` `fetchHistory`: replace `dispatch(verifyWithdraw({}))` with the paged call. Add infinite scroll / "load more" using `computeHasMore({ skip, batchLength, total, pageSize: 20 })`.
3. `WithdrawalDetailPage.js` already reads `item.steps`, `item.historyOutcomeTone`, `item.txExplorerEligible`, `item.addressUnverified`, `item.networkLabel`. Once rows come from the mapper those fields exist, so the failed / rejected / cancelled / completed steps and notes appear. No change needed there except confirming it.
4. Do **not** break declarations. `mapWithdrawHistoryRow` keeps every raw field (`...raw`), so `withdrawNeedsRecipientConfirm` still sees `status === "AWAITING_DECLARATION"` and `declaration_status`. `withdrawHistoryStatusLabel` still returns "Provide Info" for those rows. Test this case.
5. Internal-transfer history (`interal_wallet_history`) is unchanged.

### T5. Deposit follow-up

- `src/screens/wallet/DepositCoin.tsx`: after the address is fetched or generated successfully (the `get_and_generate_address` handling around L870-900, and the fetch-on-select effect), call `fetchDepositHistory()`. The web calls `loadDepositHistory()` in both places (`DepositPage/index.js` about L889 and L976).
- `src/screens/account/DepositHistoryDetail.js` rows: reorder to Status, Date, Deposit Wallet, Coin, Amount, Network, Address, TxID. Optional: show the coin icon in the Coin row like `WithdrawalDetailPage` does.
- Keep the 5-item recent list on the deposit screen (UI choice). `NewWalletHistory.js` already pages 20 at a time like the web Orders page.
- Keep `DepositDeclaration` and the declaration-aware status (`presentDepositStatus`). The web has no equivalent, so there is nothing to match.

### T6. Optional

Re-enable `<WithdrawRecentHistory ... />` in `WithdrawForm.js` (commented out around L2985-2993). The web shows a Recent / My Address area under the form. Only do this if the owner wants it, because it looks intentionally disabled.

---

## 3. Do NOT change

- Deposit / withdrawal declaration screens and helpers (`depositDeclaration.js`, `withdrawalDeclaration.js`): app-only.
- Internal AGCE-user transfer tab behaviour.
- Address book, Satoshi / MetaMask whitelist, passkey flows, `validate-address`, 24h usage check (already web parity).
- `withdraw_inr`, `withdraw_fiat_currency`, INR / fiat screens.

---

## 4. How to check it

1. Successful address withdrawal: toast, sheets close, form is empty, **Awaiting Approval** opens, `OK` opens **Recipient Amount** with correct Amount / Receive / Fee, `Done` returns to the clean form, the new row is at the top of the history list.
2. Wrong email OTP: error appears under the email field and the verify sheet re-opens. Same for mobile, authenticator and fund password.
3. Daily-limit and whitelist-only errors show the friendly messages from `mapWithdrawError`.
4. History: a FAILED row shows "Failed" and a red stepper with the failure sub-text; REJECTED, CANCELLED and COMPLETED each show their own step. A UUID tx id shows "Reference" and has no explorer link. A row with `AWAITING_DECLARATION` still shows "Provide Info" and the Confirm recipient button.
5. Scroll the history past 20 rows and the next page loads (`skip=20`).
6. Deposit: select coin and network, address appears, history refreshes. Detail rows are in web order.
7. Internal AGCE transfer still works as before.

---

## 5. Web reference (read only)

- `src/ui/Pages/WithdrawPage/useWithdrawPageController.js` (submit about L1412-1575, history refetch about L540-580)
- `src/ui/Pages/WithdrawPage/WithdrawPageStep3Overlays.jsx` (Awaiting Approval about L1450, Recipient Amount about L1480-1700)
- `src/ui/Pages/WithdrawPage/withdrawPageHelpers.js` (`mapWithdrawHistoryRow` about L479, `formatWithdrawHistoryStatus`, `buildWithdrawHistorySteps`)
- `src/api/services/withdrawService.js` (`submitWithdrawal`, `mapWithdrawError`)
- `src/ui/Pages/Order/WithdrawHistoryDetailModal.js`, `DepositHistoryDetailModal.js`, `depositHistoryShared.js`
- `src/ui/Pages/DepositPage/index.js` (`loadDepositHistory` about L802)

## 6. Not verified

This comparison is from reading the code only. The backend routes, real response shapes and the running app were not checked. T3 in particular needs a backend check.

---

## 7. Component map: which mobile file to change, and which web copy to read

The web files are copied into `web_reference/` (read only, see `web_reference/README.md`). Paths below are relative to `src/` for the app and to `web_reference/` for the web copies.

| Task | Mobile file to change | What to do there | Web copy to read |
|---|---|---|---|
| T1, T2 | `actions/walletActions.ts` (`withdrawCoin`, about L652-706) | `navigateBack` option; reject with `{message, code, failed_method}`; one toast only | `withdraw_page/useWithdrawPageController.js` (about L1412-1575) |
| T1, T2, T3 | `screens/wallet/Withdrawal/WithdrawForm.js` (`submitWithdrawalWithEnabledMethods` about L1709, `handleWithdraw` about L1840) | Post-success reset and refetch, snapshot, field errors, canonical `chain` | `withdraw_page/useWithdrawPageController.js` |
| T1 | NEW `screens/wallet/components/WithdrawAwaitingApprovalSheet.js` | Awaiting Approval popup (RBSheet) | `withdraw_page/WithdrawPageStep3Overlays.jsx` (about L1450-1490) |
| T1 | NEW `screens/wallet/components/WithdrawRecipientAmountSheet.js` | Recipient Amount summary (RBSheet) | `withdraw_page/WithdrawPageStep3Overlays.jsx` (about L1490-1700, the non-`agce_user` branch) |
| T2 | NEW import from `helper/withdrawHistoryMap.js` | `failedWithdrawVerifyField`, `mapWithdrawError` (already written) | `api/withdrawService.js` (`mapWithdrawError`) |
| T3 | `appOperation/lib/customer/index.ts` (about L171-175) | Verify route, then align `withdraw_currency_v1` | `api/withdrawService.js` (`submitWithdrawal`) |
| T4 | `actions/walletActions.ts` (`verifyWithdraw`, about L914) | `skip/limit`, parse, map with `mapWithdrawHistoryRow` | `withdraw_page/withdrawPageHelpers.js` (about L268-560), `order_history/WithdrawHistory.js` |
| T4 | `slices/walletSlice.ts` (`setWithdrawHistory`, about L156) | Add an append action for paging (or keep paging in local screen state) | `order_history/WithdrawHistory.js` (about L80-140) |
| T4 | `screens/wallet/WithdrawalHistory.js` (`fetchHistory`, about L36) | Paged fetch, load more, `computeHasMore` | `order_history/WithdrawHistory.js` |
| T4 | `screens/wallet/WithdrawRecentHistory.js` | Uses mapped rows; no layout change needed | `withdraw_page/WithdrawPageRecentSection.jsx` |
| T4 | `screens/wallet/WithdrawalDetailPage.js` | No change. Only confirm it shows the new steps | `order_history/WithdrawHistoryDetailModal.js` |
| T5 | `screens/wallet/DepositCoin.tsx` (`fetchDepositHistory` about L760; address handling about L870-900) | Call `fetchDepositHistory()` after address fetch/generate | `deposit_page/DepositPage.js` (`loadDepositHistory` about L802, calls about L889 and L976) |
| T5 | `screens/account/DepositHistoryDetail.js` (rows about L190-200) | Reorder rows | `order_history/DepositHistoryDetailModal.js` (rows about L186-270) |
| T6 (optional) | `screens/wallet/Withdrawal/WithdrawForm.js` (about L2985) | Un-comment `<WithdrawRecentHistory/>` | `withdraw_page/WithdrawPageRecentSection.jsx` |

Files that need **no** change: `screens/account/NewWalletHistory.js`, `screens/wallet/WithdrawalHistory.js` card layout, `helper/withdrawalDeclaration.js`, `helper/depositDeclaration.js`, `screens/wallet/DepositWallet.js`, `screens/wallet/WithdrawCoin.js`.

Web code is React DOM + CSS classes. Copy the **logic** (order of steps, texts, field names), not the markup. Build the UI with the app's own components (`AppText`, `Button`, `RBSheet`, `useTheme`).
