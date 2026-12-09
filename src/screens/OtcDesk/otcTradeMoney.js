/**
 * OTC decimal helpers (ported from web `OtcTrade/money.js`).
 * Amounts stay decimal strings and round half-up.
 */
/* global BigInt */
const DP = 8;

function partsOf(value) {
  let text = String(value == null ? "" : value).trim();
  if (!text) return null;
  let negative = false;
  if (text[0] === "-") {
    negative = true;
    text = text.slice(1);
  } else if (text[0] === "+") {
    text = text.slice(1);
  }
  if (text.endsWith(".")) return null;
  if (text.startsWith(".")) text = `0${text}`;
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [wholeRaw, frac = ""] = text.split(".");
  const whole = wholeRaw.replace(/^0+(?=\d)/, "") || "0";
  return { negative, whole, frac };
}

function scaled(parts) {
  const digits = `${parts.whole}${parts.frac}`.replace(/^0+(?=\d)/, "") || "0";
  return { sign: parts.negative ? -1n : 1n, int: BigInt(digits), scale: parts.frac.length };
}

function valueOf(value) {
  const parts = partsOf(value);
  if (!parts) return null;
  return scaled(parts);
}

function formatScaled(sign, int, dp) {
  if (int === 0n) return "0";
  const digits = int.toString().padStart(dp + 1, "0");
  const whole = digits.slice(0, digits.length - dp).replace(/^0+(?=\d)/, "") || "0";
  const frac = digits.slice(digits.length - dp).replace(/0+$/, "");
  const body = frac ? `${whole}.${frac}` : whole;
  return sign < 0n && body !== "0" ? `-${body}` : body;
}

function roundScaled(int, scale, dp, sign) {
  if (scale <= dp) {
    return formatScaled(sign, int * 10n ** BigInt(dp - scale), dp);
  }
  const div = 10n ** BigInt(scale - dp);
  const q = int / div;
  const r = int % div;
  const rounded = r * 2n >= div ? q + 1n : q;
  return formatScaled(sign, rounded, dp);
}

export function roundAmount(value, dp = DP) {
  const parsed = valueOf(value);
  if (!parsed) return "";
  return roundScaled(parsed.int, parsed.scale, dp, parsed.sign);
}

export function trimAmount(value, dp = DP) {
  const rounded = roundAmount(value, dp);
  if (!rounded || rounded === "0" || rounded.startsWith("-")) return "";
  return rounded;
}

export function isPositive(value) {
  return trimAmount(value) !== "";
}

export function cmp(a, b) {
  const left = valueOf(roundAmount(a) || "0");
  const right = valueOf(roundAmount(b) || "0");
  const leftInt = left.sign * left.int * 10n ** BigInt(DP - left.scale);
  const rightInt = right.sign * right.int * 10n ** BigInt(DP - right.scale);
  if (leftInt > rightInt) return 1;
  if (leftInt < rightInt) return -1;
  return 0;
}

export function mulAmount(a, b, dp = DP) {
  const left = valueOf(a);
  const right = valueOf(b);
  if (!left || !right) return "";
  return roundScaled(left.int * right.int, left.scale + right.scale, dp, left.sign * right.sign);
}

export function divAmount(a, b, dp = DP) {
  const left = valueOf(a);
  const right = valueOf(b);
  if (!left || !right || right.int === 0n) return "";
  const numer = left.int * 10n ** BigInt(right.scale + dp + 1);
  const denom = right.int * 10n ** BigInt(left.scale);
  return roundScaled(numer / denom, dp + 1, dp, left.sign * right.sign);
}

export function formatGrouped(value) {
  const rounded = roundAmount(value);
  if (!rounded) return "";
  const negative = rounded.startsWith("-");
  const body = negative ? rounded.slice(1) : rounded;
  const [whole, frac] = body.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const text = frac ? `${grouped}.${frac}` : grouped;
  return negative ? `-${text}` : text;
}

/** Keep a typed amount. Round only when more than `places` decimals were entered. */
export function sanitizeAmount(raw, places = DP) {
  let text = String(raw ?? "").replace(/[^\d.]/g, "");
  const firstDot = text.indexOf(".");
  if (firstDot >= 0) {
    text = text.slice(0, firstDot + 1) + text.slice(firstDot + 1).replace(/\./g, "");
  }
  const parts = text.split(".");
  const whole = (parts[0] || "").replace(/^0+(?=\d)/, "");
  if (parts.length === 1) return whole;
  const frac = parts[1];
  if (frac.length === 0) return `${whole || "0"}.`;
  if (frac.length <= places) return `${whole || "0"}.${frac}`;
  const rounded = roundAmount(`${whole || "0"}.${frac}`, places);
  return rounded === "0" ? "0" : rounded.replace(/^-/, "");
}

export const DP_DEFAULT = DP;

export default {
  DP: DP_DEFAULT,
  roundAmount,
  trimAmount,
  isPositive,
  cmp,
  mulAmount,
  divAmount,
  formatGrouped,
  sanitizeAmount,
};
