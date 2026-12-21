/**
 * Withdrawal history + error helpers, ported from the web app
 * (arab_global_exchange/src/ui/Pages/WithdrawPage/withdrawPageHelpers.js and
 *  arab_global_exchange/src/api/services/withdrawService.js -> mapWithdrawError).
 *
 * Place at: AGCE/src/helper/withdrawHistoryMap.js
 *
 * Important differences from the web version:
 *  - Dates use `moment` (RN/Hermes has weak toLocaleString options support).
 *  - `mapWithdrawHistoryRow` KEEPS every raw API field (`...r`) so the existing
 *    declaration logic in `helper/withdrawalDeclaration.js` (status ===
 *    "AWAITING_DECLARATION", declaration_status, ...) keeps working unchanged.
 *  - The web-only `orderTable` block is dropped (not needed on mobile).
 */
import moment from "moment";

/* ----------------------------- list parsing ----------------------------- */

/** Accepts the full API response OR an already-extracted array. */
export function extractWithdrawalHistoryList(res) {
  if (Array.isArray(res)) return res;
  if (!res || res.success === false) return [];
  const d = res.data;
  if (Array.isArray(d)) return d;
  if (d && Array.isArray(d.withdrawals)) return d.withdrawals;
  if (d && Array.isArray(d.data)) return d.data;
  if (d && Array.isArray(d.transactions)) return d.transactions;
  if (d && Array.isArray(d.rows)) return d.rows;
  if (d && Array.isArray(d.list)) return d.list;
  return [];
}

/** `{ rawRows, total }` — `total` only when `data` is an object wrapper. */
export function withdrawalHistoryApiParse(res) {
  if (res && res.success === false) return { rawRows: [], total: null };
  const rawRows = extractWithdrawalHistoryList(res);
  const d = res?.data;
  let total = null;
  if (d && typeof d === "object" && !Array.isArray(d)) {
    const rawTotal = d.total ?? d.totalCount ?? d.count ?? d.total_count;
    const n = typeof rawTotal === "string" ? Number(rawTotal) : rawTotal;
    if (Number.isFinite(n)) total = n;
  }
  return { rawRows, total };
}

/** Same rule as web Orders pages (infinite scroll). */
export function computeHasMore({ skip, batchLength, total, pageSize }) {
  if (batchLength === 0) return false;
  if (total != null) return skip + batchLength < total;
  return batchLength >= pageSize;
}

/* ------------------------------ status/steps ----------------------------- */

/**
 * Funds stay locked until an admin sends the withdrawal to Fireblocks.
 * Web `isWithdrawAwaitingAdmin`.
 */
export function isWithdrawAwaitingAdmin(raw) {
  if (!raw || typeof raw !== "object") return false;
  if (raw.awaiting_admin === true) return true;
  if (raw.awaiting_admin === false) return false;
  const status = String(raw.status || raw.transaction_status || raw.state || "")
    .trim()
    .toUpperCase()
    .replace(/-/g, "_");
  if (status === "TRAVEL_RULE_REVIEW") return true;
  if (status !== "PENDING") return false;
  const fb = raw.fireblocks_transaction_id ?? raw.fireblocksTxId ?? "";
  return fb == null || String(fb).trim() === "";
}

/** FAILED -> Failed, AWAITING_DECLARATION -> Confirm who sent..., web `formatWithdrawHistoryStatus`. */
export function formatWithdrawHistoryStatus(raw, extras = {}) {
  if (raw == null || raw === "") return "—";
  const s = String(raw).trim();
  const up = s.toUpperCase().replace(/-/g, "_");
  if (extras.awaitingAdmin && (up === "PENDING" || up === "TRAVEL_RULE_REVIEW")) {
    return up === "TRAVEL_RULE_REVIEW" ? "Under review" : "Pending approval";
  }
  const map = {
    FAILED: "Failed",
    FAILURE: "Failed",
    ERROR: "Failed",
    SUCCESS: "Completed",
    COMPLETED: "Completed",
    CONFIRMED: "Confirmed",
    DONE: "Completed",
    PENDING: "Processing",
    AWAITING_DECLARATION: "Confirm who sent this withdrawal",
    PROCESSING: "Processing",
    BROADCASTING: "Processing",
    CONFIRMING: "Processing",
    QUEUED: "Queued",
    REVIEW: "Under review",
    UNDER_REVIEW: "Under review",
    TRAVEL_RULE_REVIEW: "Under review",
    APPROVED: "Approved",
    REJECTED: "Rejected",
    REJECT: "Rejected",
    DECLINED: "Rejected",
    DENIED: "Rejected",
    ADMIN_REJECTED: "Rejected",
    CANCELLED: "Cancelled",
    CANCELED: "Cancelled",
  };
  if (/REJECT|DECLIN|DENIED/.test(up)) return "Rejected";
  if (/FAIL|ERROR/.test(up)) return "Failed";
  if (/CANCEL/.test(up)) return "Cancelled";
  if (map[up]) return map[up];
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const UUID_TX_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Explorer link only for real on-chain hashes (UUID = internal reference). */
export function withdrawHistoryTxExplorerEligible(txid) {
  if (txid == null || txid === "") return false;
  const s = String(txid).trim();
  if (UUID_TX_RE.test(s)) return false;
  if (/^0x[a-fA-F0-9]{64}$/.test(s)) return true;
  if (/^[a-fA-F0-9]{64}$/.test(s)) return true;
  return false;
}

/** "danger" | "success" | "pending" — drives stepper colour. */
export function withdrawHistoryOutcomeTone(statusUpper) {
  const u = String(statusUpper || "").toUpperCase().replace(/[\s-]+/g, "_");
  if (/REJECT|DECLIN|DENIED|FAIL|ERROR|CANCEL/.test(u)) return "danger";
  if (/^(COMPLETED|SUCCESS|CONFIRMED|DONE)$/.test(u)) return "success";
  return "pending";
}

function stepTime(v) {
  if (v == null || v === "") return "—";
  const m = moment(v);
  return m.isValid() ? m.format("DD/MM/YYYY, HH:mm:ss") : String(v);
}

export function buildWithdrawHistorySteps({ created, updated, statusUpper, statusLabel, awaitingAdmin }) {
  const tSubmit = stepTime(created);
  const tOutcome = stepTime(updated || created);
  const u = String(statusUpper || "").toUpperCase().replace(/[\s-]+/g, "_");
  const submitted = { title: "Withdrawal request submitted", time: tSubmit };

  if (u === "AWAITING_DECLARATION") {
    return [
      submitted,
      {
        title: "Confirm who is sending this withdrawal",
        subtitle: "Funds are locked. Submit the form before an admin can approve this request.",
        time: tOutcome,
        emphasized: true,
      },
    ];
  }

  if (/REJECT|DECLIN|DENIED/.test(u)) {
    return [
      submitted,
      {
        title: "Withdrawal rejected",
        subtitle: "This request was not approved. Check your email or contact support for details.",
        time: tOutcome,
        emphasized: true,
      },
    ];
  }
  if (/FAIL|ERROR/.test(u)) {
    return [
      submitted,
      {
        title: "Withdrawal failed",
        subtitle:
          "This transfer did not complete on-chain. If any balance was reserved, it is usually returned to your main wallet shortly.",
        time: tOutcome,
        emphasized: true,
      },
    ];
  }
  if (/CANCEL/.test(u)) {
    return [submitted, { title: "Withdrawal cancelled", time: tOutcome, emphasized: true }];
  }
  if (/^(COMPLETED|SUCCESS|CONFIRMED|DONE)$/.test(u)) {
    return [submitted, { title: "Transfer completed", time: tOutcome, emphasized: true }];
  }

  if (awaitingAdmin) {
    return [
      submitted,
      {
        title: u === "TRAVEL_RULE_REVIEW" ? "Under compliance review" : "Waiting for admin approval",
        subtitle:
          u === "TRAVEL_RULE_REVIEW"
            ? "This withdrawal is held for travel-rule / compliance review. You can cancel it until it is approved."
            : "Funds are locked. You can cancel until an admin approves this request.",
        time: tOutcome,
        emphasized: true,
      },
    ];
  }

  return [
    submitted,
    {
      title: statusLabel && statusLabel !== "—" ? `${statusLabel}` : "Processing withdrawal",
      subtitle: "You will receive an email when this withdrawal completes.",
      time: tOutcome,
      emphasized: true,
    },
  ];
}

/* ------------------------------- row mapper ------------------------------ */

/**
 * Normalise ONE raw `transaction/wallet-withdrawal-history` row.
 * Returns `{ ...raw, <derived fields> }` — raw fields are never removed.
 *
 * Derived fields used by WithdrawalHistory / WithdrawRecentHistory / WithdrawalDetailPage:
 *   id, statusLabel, historyOutcomeTone, steps, networkLabel, networkFee,
 *   addressFull, addressDisplay, txFull, txDisplay, txExplorerEligible,
 *   addressUnverified, source
 */
export function mapWithdrawHistoryRow(r, i = 0) {
  const raw = r && typeof r === "object" ? r : {};
  const chain = raw.chain || raw.network || raw.selected_chain || "";
  const addr = raw.withdrawal_address || raw.address || raw.to_address || "";
  const tx = raw.transaction_hash || raw.txid || raw.txId || raw.tx_id || raw.hash;
  const created = raw.createdAt || raw.created_at || raw.time || raw.date;
  const updated = raw.updatedAt || raw.updated_at;
  const statusRaw = String(raw.status || raw.transaction_status || raw.state || "").trim();
  const statusUpper = statusRaw ? statusRaw.toUpperCase().replace(/-/g, "_") : "";
  const awaitingAdmin = isWithdrawAwaitingAdmin(raw);
  const statusLabel = statusRaw ? formatWithdrawHistoryStatus(statusRaw, { awaitingAdmin }) : "—";
  const currencySource = raw.currency_id ?? raw.currencyId ?? raw.currency ?? null;
  const currencyIdRaw =
    currencySource && typeof currencySource === "object"
      ? currencySource._id ?? currencySource.id ?? currencySource.currency_id ?? currencySource.currencyId ?? ""
      : currencySource ?? "";
  const txStr = tx ? String(tx) : "";
  const trunc = (s) => {
    if (!s) return "—";
    const str = String(s);
    return str.length <= 15 ? str : `${str.slice(0, 10)}…${str.slice(-6)}`;
  };

  return {
    ...raw,
    id: raw._id || raw.id || tx || `w-${i}`,
    statusLabel,
    awaitingAdmin,
    canCancel: awaitingAdmin,
    currencyId: currencyIdRaw != null && typeof currencyIdRaw !== "object" ? String(currencyIdRaw) : "",
    historyOutcomeTone: statusUpper ? withdrawHistoryOutcomeTone(statusUpper) : "pending",
    steps: buildWithdrawHistorySteps({ created, updated, statusUpper, statusLabel, awaitingAdmin }),
    networkLabel:
      raw.chain_full_name != null && String(raw.chain_full_name).trim()
        ? String(raw.chain_full_name)
        : String(chain || "—").toUpperCase(),
    networkFee: raw.fee != null ? String(raw.fee) : raw.network_fee != null ? String(raw.network_fee) : "—",
    addressFull: addr || "",
    addressDisplay: addr ? trunc(addr) : "—",
    txFull: txStr,
    txDisplay: txStr ? trunc(txStr) : "—",
    txExplorerEligible: withdrawHistoryTxExplorerEligible(txStr),
    // Only "Unverified" when the API says so explicitly.
    addressUnverified: Boolean(
      raw.unverified === true ||
        raw.address_unverified === true ||
        raw.is_unverified === true ||
        raw.whitelist_verified === false
    ),
    source: raw.wallet || raw.walletType || raw.wallet_type || "Main Wallet",
  };
}

/* ------------------------------ error mapping ----------------------------- */

/**
 * Port of web `mapWithdrawError`. Pass the API response body or the thrown error
 * (`{ code, message, failed_method }`). `code` may be a string error code
 * ("DAILY_LIMIT_EXCEEDED") or an HTTP status number (400/403/404/500...).
 */
export function mapWithdrawError(resOrErr, statusHint) {
  const rawCode = resOrErr && resOrErr.code;
  const code = typeof rawCode === "string" ? rawCode : undefined;
  const status = typeof statusHint === "number" ? statusHint : typeof rawCode === "number" ? rawCode : undefined;
  const msg = (resOrErr && (resOrErr.message || resOrErr.msg)) || "";
  const s = String(msg).toLowerCase();

  if (code === "PASSKEY_CREDENTIAL_REQUIRED") return "Passkey verification is required. Tap Verify to try again.";
  if (code === "PASSKEY_CHALLENGE_EXPIRED") return "Passkey session expired. Tap Verify to try again.";
  if (code === "PASSKEY_NOT_FOUND")
    return "No matching passkey on this account. Register a passkey in security settings.";
  if (code === "PASSKEY_INVALID") return "Passkey verification failed. Please try again.";
  if (code === "DAILY_LIMIT_EXCEEDED") return "Daily withdrawal limit reached. Try again after the limit resets.";
  if (code === "ADDRESS_WHITELISTED_ONLY")
    return "This address is not in your address book. Add it in saved addresses and try again.";
  if (code === "INSUFFICIENT_BALANCE") return resOrErr?.message || "Insufficient balance for this withdrawal.";
  if (status === 403 || s.includes("travel") || s.includes("blocked"))
    return "This withdrawal was blocked by Travel Rule / compliance. Contact support if you need help.";
  if (status === 404 || s.includes("not found"))
    return "The selected coin or network was not found. Refresh and try again.";
  if (status === 400 || status === 422)
    return resOrErr?.message || "Please check your input and try again.";
  if (status === 500 || status === 503 || s.includes("fireblocks") || s.includes("temporarily"))
    return "Service temporarily unavailable. Please try again in a few minutes.";
  return resOrErr?.message || "Withdrawal could not be completed. Please try again.";
}

/**
 * Which verification field failed? Mirrors the branch in web
 * `submitWithdrawalWithEnabledMethods`. Returns one of
 * "email" | "mobile" | "google_authenticator" | "fund_password" | null
 */
export function failedWithdrawVerifyField(res) {
  const failed = res?.failed_method;
  const code = res?.code;
  if (failed === "mobile" || code === "MOBILE_OTP_INVALID") return "mobile";
  if (failed === "email" || code === "EMAIL_OTP_INVALID") return "email";
  if (code === "OTP_EXPIRED") return failed === "mobile" ? "mobile" : "email";
  if (failed === "google_authenticator" || code === "GOOGLE_AUTH_INVALID") return "google_authenticator";
  if (failed === "fund_password" || code === "FUND_PASSWORD_INVALID") return "fund_password";
  return null;
}
