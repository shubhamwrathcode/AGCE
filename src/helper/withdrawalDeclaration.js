import {
  buildDeclarationBody,
  declarationChoiceValue,
  localDeclarationError,
} from "./depositDeclaration";

function upper(value) {
  return String(value || "").trim().toUpperCase();
}

function textValue(value) {
  if (value == null || typeof value === "object") return "";
  return String(value).trim();
}

/** On-chain rows that still need the address-owner declaration. Internal transfers stay out. */
export function withdrawNeedsRecipientConfirm(item) {
  if (!item || typeof item !== "object") return false;
  if (item.needsRecipientConfirm === true || item.needsSenderConfirm === true) return true;
  const status = upper(
    item.status || item.withdrawal_status || item.transaction_status || ""
  );
  const declaration = upper(
    item.declaration_status ||
      item.declarationStatus ||
      item.declaration?.status ||
      item.declaration?.declaration_status ||
      ""
  );
  if (status === "AWAITING_DECLARATION" && (declaration === "PENDING" || declaration === "")) {
    return true;
  }
  return upper(item.statusLabel) === "PROVIDE INFO";
}

/** History pill. Web shows "Provide Info" and keeps the confirm button off the row. */
export function withdrawHistoryStatusLabel(item, isAddress) {
  if (!isAddress) return item?.status === 1 ? "Completed" : "Pending";
  if (withdrawNeedsRecipientConfirm(item)) return "Provide Info";
  const label = textValue(item?.statusLabel || item?.status);
  return label || "—";
}

export function localWithdrawalDeclarationError(state) {
  const message = localDeclarationError(state);
  if (message === "Say whether you sent this deposit") {
    return "Say whether you will receive this withdrawal";
  }
  return message;
}

/** Same body as the shared deposit declaration model the web uses for both flows. */
export function buildWithdrawalDeclarationBody(state) {
  return buildDeclarationBody(state);
}

export function classifyWithdrawalDetail(res) {
  const data = res?.data && typeof res.data === "object" ? res.data : null;
  const card = data?.withdrawal || data?.withdraw || data?.deposit || null;
  if (res?.success === true && card) {
    return { kind: "ok", data: { ...data, withdrawal: card } };
  }
  const code = res?.code || "";
  if (code === "WITHDRAWAL_NOT_FOUND" || code === "DEPOSIT_NOT_FOUND") return { kind: "leave" };
  return { kind: "error", message: res?.message || "Could not load this withdrawal." };
}

export function classifyWithdrawalSubmit(res) {
  if (res && res.success === true) {
    return { kind: "ok", message: res.message || "", data: res.data && typeof res.data === "object" ? res.data : {} };
  }
  const code = res?.code || "";
  if (code === "DECLARATION_INVALID") {
    return { kind: "invalid", message: res?.message || "" };
  }
  if (code === "WITHDRAWAL_NOT_FOUND" || code === "DEPOSIT_NOT_FOUND" || code === "DECLARATION_NOT_REQUIRED") {
    return { kind: "leave" };
  }
  return { kind: "retry" };
}

const FALLBACK_FORM = {
  sender_is_self: [
    { value: true, label: "I will receive this withdrawal" },
    { value: false, label: "Someone else will receive this withdrawal" },
  ],
  sender_type: [
    { value: "PERSONAL", label: "Individual" },
    { value: "COMPANY", label: "Company" },
  ],
  source_type: [
    { value: "PRIVATE_WALLET", label: "Private wallet" },
    { value: "EXCHANGE", label: "Exchange" },
  ],
};

function relabelOption(opt) {
  const label = String(opt?.label || "");
  if (/i sent this deposit/i.test(label)) {
    return { ...opt, label: "I will receive this withdrawal" };
  }
  if (/someone else sent/i.test(label)) {
    return { ...opt, label: "Someone else will receive this withdrawal" };
  }
  return opt;
}

export function withWithdrawalFormOptions(form) {
  const source = form && typeof form === "object" ? form : {};
  const pick = (key, alias) => {
    const primary = source[key];
    const alt = alias ? source[alias] : null;
    if (Array.isArray(primary) && primary.length) return primary;
    if (Array.isArray(alt) && alt.length) return alt;
    return FALLBACK_FORM[key];
  };
  return {
    sender_is_self: pick("sender_is_self", "recipient_is_self").map((opt) =>
      relabelOption({ ...opt, value: declarationChoiceValue(opt?.value) })
    ),
    sender_type: pick("sender_type", "recipient_type"),
    source_type: pick("source_type"),
  };
}
