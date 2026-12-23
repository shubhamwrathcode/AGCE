import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SystemBars } from "react-native-edge-to-edge";
import FastImage from "react-native-fast-image";
import Toast from "react-native-simple-toast";
import { AppText as BaseAppText, BOLD, MEDIUM, SEMI_BOLD } from "../../shared";
import CoinIcon from "../../common/CoinIcon";
import NavigationService from "../../navigation/NavigationService";
import {
  KYC_STATUS_SCREEN,
  OTC_HISTORY_SCREEN,
} from "../../navigation/routes";
import { useTheme } from "../../hooks/useTheme";
import { useAppSelector } from "../../store/hooks";
import { SocketContext } from "../../SocketProvider";
import { appOperation } from "../../appOperation";
import { back_ic, historyIcon, tetherIcon } from "../../helper/ImageAssets";
import { fontFamilyBold, fontFamilyMedium, fontFamilySemiBold } from "../../theme/typography";
import { OtcTradeApi } from "./otcTradeApi";
import {
  cmp,
  divAmount,
  formatGrouped,
  isPositive,
  mulAmount,
  roundAmount,
  sanitizeAmount,
  trimAmount,
} from "./otcTradeMoney";
import { isSettled, runTransaction } from "../../services/transactions/runTransaction";
import { statusChecks } from "../../services/transactions/statusChecks";
import { isClosedRequest, receivesPaperDraft, stageLabel } from "./otcTradeStatus";

const GOLD = "#D1AA67";
const WEIGHT_FONTS =
  Platform.OS === "ios"
    ? { [BOLD]: "Inter18pt-Bold", [SEMI_BOLD]: "Inter18pt-SemiBold", [MEDIUM]: "Inter18pt-Medium" }
    : { [BOLD]: fontFamilyBold, [SEMI_BOLD]: fontFamilySemiBold, [MEDIUM]: fontFamilyMedium };

const AppText = ({ weight, style, ...props }) => (
  <BaseAppText
    weight={weight}
    style={WEIGHT_FONTS[weight] ? [{ fontFamily: WEIGHT_FONTS[weight] }, style] : style}
    {...props}
  />
);

function buildPalette(isDark, themeColors) {
  return {
    page: themeColors.background,
    text: themeColors.text,
    muted: isDark ? "rgba(255,255,255,0.55)" : "#64748B",
    line: isDark ? "rgba(255,255,255,0.08)" : "#E6EBF2",
    input: isDark ? "#12161C" : "#FFFFFF",
    inputBorder: isDark ? themeColors.border : "#E2E8F0",
    sheet: themeColors.background,
    chip: isDark ? "#232A36" : "#F1F5F9",
    cardBorder: themeColors.border,
    goldSoft: "rgba(209,170,103,0.16)",
    danger: themeColors.spotTradeSell || "#ED4E4E",
    overlay: "rgba(0,0,0,0.6)",
  };
}

function toast(message) {
  if (!message) return;
  Toast.showWithGravity(String(message), Toast.SHORT, Toast.BOTTOM);
}

function isKycVerified(v) {
  return Number(v) === 2;
}

function kycTradeCtaLabel(v) {
  switch (Number(v)) {
    case 1:
      return "Finish verification";
    case 3:
      return "Kyc Rejected Verify Again";
    case 4:
      return "Verification under review";
    case 5:
      return "Submit KYC again";
    default:
      return "Submit Kyc";
  }
}

function toCanonicalStatus(raw) {
  if (raw == null || raw === "") return "";
  const s = String(raw).trim();
  const low = s.toLowerCase();
  const legacy = {
    not_started: "NOT_STARTED",
    pending: "PENDING",
    submitted: "PENDING",
    under_review: "PENDING",
    approved: "APPROVED",
    rejected: "REJECTED",
    expired: "EXPIRED",
  };
  if (legacy[low]) return legacy[low];
  const up = s.toUpperCase().replace(/-/g, "_");
  if (["VERIFIED", "SUCCESS", "COMPLETE"].includes(up)) return "APPROVED";
  if (["IN_PROGRESS", "SUBMITTED", "PROCESSING", "REVIEW", "IN_REVIEW", "AWAITING", "INITIATED", "STARTED", "RESUBMITTED"].includes(up)) {
    return "PENDING";
  }
  if (["DECLINED", "FAILED", "CANCELLED"].includes(up)) return "REJECTED";
  return up;
}

function unwrapStatusPayload(res) {
  if (!res || typeof res !== "object") return null;
  if (res.success === true && res.data != null) {
    if (typeof res.data === "object" && res.data.data != null && !Array.isArray(res.data.data)) {
      return res.data.data;
    }
    return res.data;
  }
  if (res.data != null && res.data.status) return res.data;
  if (res.status) return res;
  return null;
}

function messageOf(res) {
  const code = res && res.code != null ? String(res.code) : "";
  if (code === "KYC_REQUIRED") return (res && res.message) || "Verified KYC is required before OTC trading.";
  if (code === "KYB_REQUIRED") return (res && res.message) || "Business verification must be approved before OTC trading.";
  if (code === "SANCTIONS_BLOCKED") return (res && res.message) || "Sanctions screening blocks this account from OTC.";
  const text = (res && (res.message || (typeof res.code === "string" ? res.code : ""))) || "Request failed.";
  if (res && String(res.code) === "INVENTORY_LOW") return "";
  if (/treasury does not have enough/i.test(String(text))) return "";
  return text;
}

function isIdentityGateError(text) {
  return /kyc|kyb|business verification|sanctions/i.test(String(text || ""));
}

function placesOf(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 8 ? n : 8;
}

function basePlaces(pair) {
  return placesOf(pair && pair.basePrecision);
}

function quotePlaces(pair) {
  return placesOf(pair && pair.quotePrecision);
}

function payPlaces(pair, side) {
  return side === "BUY" ? quotePlaces(pair) : basePlaces(pair);
}

function getPlaces(pair, side) {
  return side === "BUY" ? basePlaces(pair) : quotePlaces(pair);
}

function spotFree(row, dp = 8) {
  if (!row) return null;
  const rounded = roundAmount(String(row.balance || "0"), placesOf(dp));
  if (!rounded || rounded === "0" || rounded.startsWith("-")) return "0";
  return rounded;
}

function formatPrice(value) {
  const text = formatGrouped(value);
  return text || (value === 0 || value === "0" ? "0" : "—");
}

function sideRate(row, side) {
  if (!row) return "";
  if (side === "BUY") return row.buyPay || "";
  return row.sellGet || "";
}

function receivesDraft(row) {
  if (!row || row.category !== "fiat") return false;
  if (row.getKind === "fiat") return true;
  if (row.payKind === "fiat") return false;
  return true;
}

function waitingStepCopy(row) {
  const number = row && row.number ? row.number : "this trade";
  if (row && row.category === "fiat" && receivesDraft(row)) {
    return {
      body: `Complete the demand draft for ${number}. This trade stays open until you finish this step.`,
      button: "Complete demand draft",
    };
  }
  if (row && row.category === "fiat") {
    return {
      body: `Choose where to receive crypto for ${number}. This trade stays open until you finish this step.`,
      button: "Complete receive crypto",
    };
  }
  return {
    body: `Complete settlement for ${number}. This trade stays open until you finish this step.`,
    button: "Complete settlement",
  };
}

const SMALL_WORDS = [
  "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const TENS_WORDS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const SCALE_WORDS = ["", "Thousand", "Million", "Billion", "Trillion"];

function underThousandWords(value) {
  if (value < 20) return SMALL_WORDS[value];
  if (value < 100) {
    const rest = value % 10;
    const tens = TENS_WORDS[Math.floor(value / 10)];
    return rest ? `${tens} ${SMALL_WORDS[rest]}` : tens;
  }
  const rest = value % 100;
  const head = `${SMALL_WORDS[Math.floor(value / 100)]} Hundred`;
  return rest ? `${head} and ${underThousandWords(rest)}` : head;
}

function integerWordsFromDigits(digits) {
  const text = String(digits || "").replace(/\D/g, "").replace(/^0+/, "") || "0";
  if (text === "0") return "Zero";
  if (text.length > 15) return "";
  const groups = [];
  for (let end = text.length; end > 0; end -= 3) {
    groups.push(Number(text.slice(Math.max(0, end - 3), end)));
  }
  const parts = [];
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    if (!groups[index]) continue;
    const words = underThousandWords(groups[index]);
    parts.push(SCALE_WORDS[index] ? `${words} ${SCALE_WORDS[index]}` : words);
  }
  const lowest = groups.findIndex((group) => group > 0);
  if (parts.length > 1 && lowest >= 0 && groups[lowest] < 100) {
    parts[parts.length - 1] = `and ${parts[parts.length - 1]}`;
  }
  return parts.join(" ");
}

function aedAmountInWords(amount) {
  const text = String(amount == null ? "" : amount).trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return "";
  let [dirhams, fraction = ""] = text.split(".");
  dirhams = dirhams.replace(/^0+/, "") || "0";
  let fils = Number((fraction + "00").slice(0, 2));
  if (fraction.length > 2 && fraction[2] >= "5") {
    fils += 1;
    if (fils >= 100) {
      fils = 0;
      const chars = dirhams.split("");
      let carry = 1;
      for (let index = chars.length - 1; index >= 0 && carry; index -= 1) {
        const next = Number(chars[index]) + carry;
        chars[index] = String(next % 10);
        carry = next >= 10 ? 1 : 0;
      }
      if (carry) chars.unshift("1");
      dirhams = chars.join("").replace(/^0+/, "") || "0";
    }
  }
  const dirhamValue = dirhams.replace(/^0+/, "") || "0";
  const parts = [];
  if (dirhamValue !== "0") parts.push(`${integerWordsFromDigits(dirhamValue)} ${dirhamValue === "1" ? "Dirham" : "Dirhams"}`);
  if (fils) parts.push(`${underThousandWords(fils)} ${fils === 1 ? "Fil" : "Fils"}`);
  if (!parts.length) return "";
  return parts.length === 2 ? `${parts[0]} and ${parts[1]} Only` : `${parts[0]} Only`;
}

function readyAmount(value, dp = 8) {
  return trimAmount(String(value ?? "").replace(/\.$/, ""), placesOf(dp));
}

function estimatedGet(pair, side, payAmount) {
  const pay = readyAmount(payAmount, payPlaces(pair, side));
  const rate = trimAmount(sideRate(pair, side), quotePlaces(pair));
  if (!pair || !pay || !rate) return "";
  const received = side === "BUY" ? divAmount(pay, rate) : mulAmount(pay, rate);
  return trimAmount(received, getPlaces(pair, side));
}

function payFromGet(pair, side, getAmount) {
  const get = readyAmount(getAmount, getPlaces(pair, side));
  const rate = trimAmount(sideRate(pair, side), quotePlaces(pair));
  if (!pair || !get || !rate) return "";
  const pay = side === "BUY" ? mulAmount(get, rate) : divAmount(get, rate);
  return trimAmount(pay, payPlaces(pair, side));
}

function effectiveBound(pairRaw, deskRaw) {
  const pair = trimAmount(pairRaw);
  if (pair) return pair;
  const desk = trimAmount(deskRaw);
  if (desk) return desk;
  return "";
}

function payLimitBounds(pair, side, desk) {
  const deskMin = desk && desk.min;
  const deskMax = desk && desk.max;
  if (!pair) return { min: effectiveBound(0, deskMin), max: effectiveBound(0, deskMax), asset: "" };
  if (side === "BUY") {
    return {
      min: effectiveBound(pair.minQuote, deskMin),
      max: effectiveBound(pair.maxQuote, deskMax),
      asset: pair.quote || "",
    };
  }
  return {
    min: effectiveBound(pair.minBase, deskMin),
    max: effectiveBound(pair.maxBase, deskMax),
    asset: pair.base || "",
  };
}

function limitHint(pair, side, desk) {
  const { min, max, asset } = payLimitBounds(pair, side, desk);
  if (!asset) return "";
  const parts = [];
  if (isPositive(min)) parts.push(`Min ${asset}: ${formatPrice(min)}`);
  if (isPositive(max)) parts.push(`Max ${asset}: ${formatPrice(max)}`);
  return parts.join(" · ");
}

function clientLimitError(pair, side, payAmount, desk) {
  if (!pair) return "Select a pair first.";
  const pay = readyAmount(payAmount, payPlaces(pair, side));
  if (!pay) return "Enter how much you pay.";
  const { min, max, asset } = payLimitBounds(pair, side, desk);
  if (isPositive(min) && cmp(pay, min) < 0) return `Minimum is ${formatPrice(min)} ${asset}.`;
  if (isPositive(max) && cmp(pay, max) > 0) return `Maximum is ${formatPrice(max)} ${asset}.`;
  return "";
}

function assetIconCoin(pair, asset) {
  const code = String(asset || "").trim().toUpperCase();
  if (!code) return { short_name: "" };
  let iconPath = "";
  if (pair) {
    if (String(pair.base || "").toUpperCase() === code) iconPath = pair.baseIcon || "";
    else if (String(pair.quote || "").toUpperCase() === code) iconPath = pair.quoteIcon || "";
  }
  return {
    short_name: code,
    base_currency: code,
    icon_path: iconPath,
  };
}

function pairIconCoin(row) {
  const base = String(row?.base || row?.symbol || "").split(/[/_]/)[0].trim().toUpperCase();
  return {
    short_name: base,
    base_currency: base,
    icon_path: row?.baseIcon || row?.icon_path || "",
  };
}

function showTradeNotice(row) {
  if (!row) return;
  const reason =
    row.holdReason && (receivesPaperDraft(row) || !/collect your dd/i.test(row.holdReason))
      ? ` ${row.holdReason}`
      : "";
  toast(`Request ${row.number} is ${stageLabel(row.status, row)}.${reason}`);
}

const FLOW_STEPS = [
  { n: 1, label: "Select Pair" },
  { n: 2, label: "Enter Amount" },
  { n: 3, label: "Confirm Details" },
  { n: 4, label: "Complete" },
];

function OtcFlowSteps({ active, palette, compact = false }) {
  return (
    <View style={[styles.flowSteps, compact && styles.flowStepsCompact]} accessibilityLabel="OTC trade steps">
      <View style={styles.flowTrack}>
        {FLOW_STEPS.map((item, index) => {
          const done = active > item.n;
          const on = active === item.n;
          return (
            <React.Fragment key={item.n}>
              {index > 0 ? (
                <View style={[styles.flowConnector, { backgroundColor: done || on ? GOLD : palette.line }]} />
              ) : null}
              <View style={styles.flowItem}>
                <View
                  style={[
                    styles.flowNum,
                    {
                      backgroundColor: done || on ? GOLD : palette.chip,
                      borderColor: done || on ? GOLD : palette.inputBorder,
                    },
                  ]}
                >
                  <AppText weight={SEMI_BOLD} style={{ color: done || on ? "#1B1B1B" : palette.muted, fontSize: 11 }}>
                    {item.n}
                  </AppText>
                </View>
                {!compact ? (
                  <AppText
                    weight={on ? SEMI_BOLD : MEDIUM}
                    style={{
                      color: on ? GOLD : done ? palette.text : palette.muted,
                      fontSize: 10,
                      marginTop: 4,
                      textAlign: "center",
                    }}
                    numberOfLines={2}
                  >
                    {item.label}
                  </AppText>
                ) : null}
              </View>
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );
}

function SheetHeader({ title, hint, onClose, onBack, palette, badge = "OTC Desk" }) {
  return (
    <View>
      <View style={styles.sheetTop}>
        {onBack ? (
          <TouchableOpacity onPress={onBack} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 14 }}>← Back</AppText>
          </TouchableOpacity>
        ) : (
          <View style={[styles.badge, { backgroundColor: palette.goldSoft }]}>
            <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 11 }}>{badge}</AppText>
          </View>
        )}
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <AppText weight={BOLD} style={{ color: palette.muted, fontSize: 22, lineHeight: 24 }}>×</AppText>
        </TouchableOpacity>
      </View>
      {onBack ? (
        <View style={[styles.badge, { backgroundColor: palette.goldSoft, alignSelf: "flex-start", marginBottom: 8 }]}>
          <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 11 }}>{badge}</AppText>
        </View>
      ) : null}
      <AppText weight={BOLD} style={{ color: palette.text, fontSize: 20, marginBottom: 6 }}>{title}</AppText>
      {hint ? <AppText style={{ color: palette.muted, fontSize: 13, marginBottom: 12, lineHeight: 18 }}>{hint}</AppText> : null}
    </View>
  );
}

function AmountRow({
  label,
  rightLabel,
  value,
  onChangeText,
  asset,
  pair,
  palette,
  editable = true,
  onMax,
}) {
  return (
    <View style={[styles.amountRow, { borderColor: palette.inputBorder, backgroundColor: palette.input }]}>
      <View style={styles.amountRowTop}>
        <AppText style={{ color: palette.muted, fontSize: 12 }}>{label}</AppText>
        <View style={styles.rowRight}>
          {rightLabel ? <AppText style={{ color: palette.muted, fontSize: 12 }}>{rightLabel}</AppText> : null}
          {onMax ? (
            <TouchableOpacity onPress={onMax} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
              <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 12, marginLeft: 6 }}>Max</AppText>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
      <View style={styles.amountRowMain}>
        <TextInput
          value={value}
          onChangeText={editable ? onChangeText : undefined}
          editable={editable}
          placeholder="0.00"
          placeholderTextColor={palette.muted}
          keyboardType="decimal-pad"
          style={[styles.amountInput, { color: palette.text }]}
        />
        <View style={styles.assetChip}>
          <CoinIcon
            coin={assetIconCoin(pair, asset)}
            style={styles.assetIcon}
            fallback={String(asset || "").toUpperCase() === "USDT" ? tetherIcon : undefined}
          />
          <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 14 }}>{asset || "—"}</AppText>
        </View>
      </View>
    </View>
  );
}

const OtcTrade = () => {
  const { isDark, colors: themeColors } = useTheme();
  const palette = buildPalette(isDark, themeColors);
  const insets = useSafeAreaInsets();
  const headerTop = insets.top || (Platform.OS === "ios" ? 59 : StatusBar.currentHeight || 24);
  const userData = useAppSelector((state) => state.auth.userData);
  const { socket } = useContext(SocketContext) || {};

  const [category, setCategory] = useState("all");
  const [pairs, setPairs] = useState([]);
  const [pairId, setPairId] = useState("");
  const [side, setSide] = useState("SELL");
  const [payAmount, setPayAmount] = useState("");
  const [getInput, setGetInput] = useState("");
  const [amountSource, setAmountSource] = useState("pay");
  const [quote, setQuote] = useState(null);
  const [balance, setBalance] = useState(null);
  const [error, setError] = useState("");
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [popup, setPopup] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [choice, setChoice] = useState(null);
  const [mustChoose, setMustChoose] = useState(false);
  const [detailPath, setDetailPath] = useState("");
  const [details, setDetails] = useState({
    destination: "spot",
    reference: "",
    purpose: "",
    payeeName: "",
    payeeConfirm: "",
    nameConfirmed: false,
  });
  const [detailError, setDetailError] = useState("");
  const [requests, setRequests] = useState([]);
  const [pairQuery, setPairQuery] = useState("");
  const [kybApproved, setKybApproved] = useState(null);
  const [deskNotional, setDeskNotional] = useState({ min: "1000", max: "100000" });
  const [pairsLoading, setPairsLoading] = useState(true);

  const loadSeq = useRef(0);
  const pairsFlight = useRef(null);
  const pairsLoadedAt = useRef(0);
  const pairsAgain = useRef(false);
  const restoredChoiceRef = useRef(false);

  const isLoggedIn = Boolean(userData) || Boolean(appOperation.customerToken);
  const isBusiness = useMemo(() => {
    const type = String(
      userData?.customer_type || userData?.customerType || userData?.account_type || userData?.accountType || ""
    )
      .trim()
      .toUpperCase();
    return type === "BUSINESS";
  }, [userData]);
  const kycFieldKnown = userData != null && Object.prototype.hasOwnProperty.call(userData, "kycVerified");
  const kycKnown = Boolean(userData) && kycFieldKnown;
  const kycOk = kycKnown && isKycVerified(userData.kycVerified);

  const pair = pairs.find((row) => row.id === pairId) || null;

  const loadPairs = useCallback(() => {
    if (pairsFlight.current) {
      pairsAgain.current = true;
      return pairsFlight.current;
    }
    const seq = loadSeq.current + 1;
    loadSeq.current = seq;
    setPairsLoading(true);
    const job = Promise.all([OtcTradeApi.pairs("crypto"), OtcTradeApi.pairs("fiat")])
      .then(([cryptoRes, fiatRes]) => {
        if (seq !== loadSeq.current) return;
        const take = (res) => {
          if (!res || res.success === false) return { rows: null, error: messageOf(res), desk: null };
          const raw = res.data;
          const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : [];
          const desk =
            raw && !Array.isArray(raw)
              ? {
                  min:
                    raw.min_notional != null && String(raw.min_notional).trim() !== ""
                      ? String(raw.min_notional)
                      : "1000",
                  max:
                    raw.max_notional != null && String(raw.max_notional).trim() !== ""
                      ? String(raw.max_notional)
                      : "100000",
                }
              : null;
          return { rows: list, error: "", desk };
        };
        const crypto = take(cryptoRes);
        const fiat = take(fiatRes);
        if (crypto.rows == null && fiat.rows == null) {
          setError(crypto.error || fiat.error || "Active pairs could not be loaded.");
          setPairs([]);
          return;
        }
        const rows = [...(crypto.rows || []), ...(fiat.rows || [])];
        if (crypto.error || fiat.error) setError(crypto.error || fiat.error);
        else setError("");
        const desk = crypto.desk || fiat.desk;
        if (desk) setDeskNotional(desk);
        setPairs(rows);
        pairsLoadedAt.current = Date.now();
        setPairId((current) => (rows.some((row) => row.id === current) ? current : rows[0] ? rows[0].id : ""));
      })
      .finally(() => {
        if (seq === loadSeq.current) setPairsLoading(false);
        pairsFlight.current = null;
        if (pairsAgain.current) {
          pairsAgain.current = false;
          loadPairs();
        }
      });
    pairsFlight.current = job;
    return job;
  }, []);

  useEffect(() => {
    loadPairs();
  }, [loadPairs]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") loadPairs();
    });
    return () => sub.remove();
  }, [loadPairs]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      if (pairsLoadedAt.current && Date.now() - pairsLoadedAt.current < 30000) return;
      loadPairs();
    }, 5000);
    return () => clearInterval(timer);
  }, [loadPairs]);

  useEffect(() => {
    if (!socket) return undefined;
    let waitTimer = 0;
    let fallbackTimer = 0;
    const stopFallback = () => {
      if (waitTimer) {
        clearTimeout(waitTimer);
        waitTimer = 0;
      }
      if (fallbackTimer) {
        clearInterval(fallbackTimer);
        fallbackTimer = 0;
      }
    };
    const startFallback = () => {
      if (waitTimer || fallbackTimer || socket.connected) return;
      waitTimer = setTimeout(() => {
        waitTimer = 0;
        if (socket.connected || fallbackTimer) return;
        loadPairs();
        fallbackTimer = setInterval(() => {
          if (AppState.currentState === "active" && !socket.connected) loadPairs();
        }, 5000);
      }, 5000);
    };
    const onPairs = () => {
      loadPairs();
    };
    const onDisconnect = () => {
      startFallback();
    };
    const onConnect = () => {
      const refresh = Boolean(waitTimer || fallbackTimer);
      stopFallback();
      if (refresh) loadPairs();
    };
    socket.on("otc-trade:pairs", onPairs);
    socket.on("disconnect", onDisconnect);
    socket.on("connect", onConnect);
    if (!socket.connected) startFallback();
    return () => {
      stopFallback();
      socket.off("otc-trade:pairs", onPairs);
      socket.off("disconnect", onDisconnect);
      socket.off("connect", onConnect);
    };
  }, [socket, loadPairs]);

  const categoryPairs =
    category === "all" ? pairs : pairs.filter((row) => String(row.category || "").toLowerCase() === category);
  const activeRequests = requests.filter((row) => !isClosedRequest(row.status));
  const waitingChoices = activeRequests.filter((row) => row.status === "AWAITING_CHOICE");
  const query = pairQuery.trim().toLowerCase();
  const matchesQuery = (row) => {
    if (!query) return true;
    return `${row.symbol || ""} ${row.base || ""} ${row.quote || ""}`.toLowerCase().includes(query);
  };
  const deskPairs = categoryPairs.filter(matchesQuery);
  const emptyPairMessage = !pairs.length
    ? error || "No active pairs yet."
    : !categoryPairs.length
      ? category === "fiat"
        ? "No active fiat pairs yet."
        : category === "crypto"
          ? "No active crypto pairs yet."
          : "No active pairs yet."
      : "No pairs match this search.";

  useEffect(() => {
    if (quoteOpen) return;
    if (!categoryPairs.length) return;
    if (!categoryPairs.some((row) => row.id === pairId)) setPairId(categoryPairs[0].id);
  }, [quoteOpen, category, categoryPairs, pairId]);

  useEffect(() => {
    if (!quoteOpen || pairId || !pairs.length) return;
    const pool =
      category === "all"
        ? pairs
        : pairs.filter((row) => String(row.category || "").toLowerCase() === category);
    const first = pool[0] || pairs[0];
    if (!first) return;
    setPairId(first.id);
  }, [quoteOpen, pairId, pairs, category]);

  const balanceAsset = pair ? (side === "BUY" ? pair.quote : pair.base) : "";

  useEffect(() => {
    if (!balanceAsset || !quoteOpen) return undefined;
    let stop = false;
    OtcTradeApi.balance(balanceAsset).then((res) => {
      if (!stop && res && res.success !== false) setBalance(res.data);
    });
    return () => {
      stop = true;
    };
  }, [balanceAsset, quoteOpen]);

  useEffect(() => {
    if (!isBusiness) {
      setKybApproved(true);
      return undefined;
    }
    if (!quoteOpen || !kycOk) {
      setKybApproved(null);
      return undefined;
    }
    let stop = false;
    appOperation.customer
      .get_kyb_status()
      .then((res) => {
        if (stop) return;
        const payload = unwrapStatusPayload(res);
        const status = toCanonicalStatus(payload?.status);
        setKybApproved(status === "APPROVED");
      })
      .catch(() => {
        if (!stop) setKybApproved(null);
      });
    return () => {
      stop = true;
    };
  }, [isBusiness, quoteOpen, kycOk]);

  useEffect(() => {
    if (!pairId || !isPositive(readyAmount(payAmount, payPlaces(pair, side)))) {
      setQuote(null);
      return undefined;
    }
    if (kycKnown && !kycOk) {
      setQuote(null);
      return undefined;
    }
    if (isBusiness && kybApproved === false) {
      setQuote(null);
      return undefined;
    }
    let stop = false;
    const timer = setTimeout(() => {
      OtcTradeApi.quote({ pairId, side, payAmount }).then((res) => {
        if (stop) return;
        if (!res || res.success === false) {
          setQuote(null);
          setError(messageOf(res));
          return;
        }
        setError("");
        setQuote(res.data);
      }).catch(() => {
        if (stop) return;
        setQuote(null);
        setError("The price could not be loaded.");
      });
    }, 400);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [pairId, side, payAmount, kycKnown, kycOk, isBusiness, kybApproved, pair]);

  const loadRequests = useCallback(() => {
    if (!isLoggedIn) return;
    OtcTradeApi.requests().then((res) => {
      if (res && res.success !== false) setRequests(Array.isArray(res.data) ? res.data : []);
    });
  }, [isLoggedIn]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (restoredChoiceRef.current || !requests.length) return;
    restoredChoiceRef.current = true;
    if (choice || popup || quoteOpen) return;
    const waiting = requests
      .filter((row) => row.status === "AWAITING_CHOICE")
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
    if (!waiting) return;
    setChoice(waiting);
    setMustChoose(false);
    setDetailPath(waiting.category === "fiat" ? "dd" : "settlement");
    setDetails({
      destination: "spot",
      reference: "",
      purpose: "",
      payeeName: "",
      payeeConfirm: "",
      nameConfirmed: false,
    });
    setDetailError("");
  }, [requests, choice, popup, quoteOpen]);

  const payAsset = quote ? quote.payAsset : pair ? (side === "BUY" ? pair.quote : pair.base) : "";
  const getAsset = quote ? quote.getAsset : pair ? (side === "BUY" ? pair.base : pair.quote) : "";
  const payDp = payPlaces(pair, side);
  const getDp = getPlaces(pair, side);
  const available = spotFree(balance, payDp);
  const liveGet = estimatedGet(pair, side, payAmount);
  const typedPay = readyAmount(payAmount, payDp);
  const shownGet =
    quote && quote.side === side && typedPay && cmp(quote.payAmount, typedPay) === 0
      ? trimAmount(quote.getAmount, getDp)
      : liveGet;
  const shortBalance = available != null && typedPay && cmp(available, typedPay) < 0;
  const shownError = /treasury does not have enough/i.test(String(error || "")) ? "" : error;
  const sanctionsBlocked = /sanctions/i.test(String(shownError || ""));
  const needsKyc = kycKnown && !kycOk;
  const needsKyb = Boolean(isBusiness && kycOk && kybApproved === false);
  const identityPending = Boolean(
    (!kycKnown && quoteOpen) || (isBusiness && kycOk && kybApproved == null && quoteOpen)
  );
  const identityGate = needsKyc || needsKyb;
  const identityLabel = needsKyb ? "Submit KYB" : kycTradeCtaLabel(userData?.kycVerified);
  const limitError = typedPay ? clientLimitError(pair, side, payAmount, deskNotional) : "";
  const sizeHints = limitHint(pair, side, deskNotional);

  const flowStep = choice ? 4 : popup ? 3 : quoteOpen ? 2 : 1;
  const activeModal = choice
    ? "choice"
    : popup && quote && !choice
      ? "confirm"
      : quoteOpen && pair
        ? "quote"
        : "";

  const goIdentity = (toKyb) => {
    // onPress may pass a press event — only treat an explicit boolean as KYB intent.
    const openKyb = typeof toKyb === "boolean" ? toKyb : needsKyb;
    // Close sheets first — RN Modal can stay on top of the next screen if we navigate same tick.
    setQuoteOpen(false);
    setPopup(false);
    setPayAmount("");
    setGetInput("");
    setAmountSource("pay");
    setQuote(null);
    setError("");
    // Web parity: KYB → /user_profile/kyb, KYC → /user_profile/kyc (Didit status page).
    setTimeout(() => {
      NavigationService.navigate(KYC_STATUS_SCREEN, { from: openKyb ? "kyb" : "kyc" });
    }, 50);
  };

  const openHistory = () => {
    setQuoteOpen(false);
    setPopup(false);
    setPayAmount("");
    setGetInput("");
    setAmountSource("pay");
    setQuote(null);
    setError("");
    setTimeout(() => {
      NavigationService.navigate(OTC_HISTORY_SCREEN, { initialTab: "history" });
    }, 50);
  };

  const openPair = (row) => {
    setPairId(row.id);
    setSide("SELL");
    setPayAmount("");
    setGetInput("");
    setAmountSource("pay");
    setQuote(null);
    setError("");
    setPairQuery("");
    setPopup(false);
    if (!mustChoose) {
      setChoice(null);
      setDetailPath("");
    }
    setQuoteOpen(true);
  };

  const resumeWaitingChoice = (row) => {
    if (!row) return false;
    setPopup(false);
    setQuoteOpen(false);
    setChoice(row);
    setMustChoose(true);
    setDetailPath(row.category === "fiat" ? "dd" : "settlement");
    setDetails({
      destination: "spot",
      reference: "",
      purpose: "",
      payeeName: "",
      payeeConfirm: "",
      nameConfirmed: false,
    });
    setDetailError("");
    setError("");
    return true;
  };

  const openDetails = (kind, row) => {
    if (row) setChoice(row);
    setMustChoose(false);
    setQuoteOpen(false);
    setPopup(false);
    setDetailPath(kind);
    setDetails({
      destination: "spot",
      reference: "",
      purpose: "",
      payeeName: "",
      payeeConfirm: "",
      nameConfirmed: false,
    });
    setDetailError("");
  };

  const closeQuotePopup = () => {
    setQuoteOpen(false);
    setPayAmount("");
    setGetInput("");
    setAmountSource("pay");
    setQuote(null);
    setError("");
    setPopup(false);
  };

  const closeDdPopup = () => {
    if (submitting) return;
    setMustChoose(false);
    setChoice(null);
    setDetailPath("");
    setDetailError("");
  };

  const closeChoice = () => {
    if (mustChoose) return;
    setChoice(null);
    setDetailPath("");
    setDetailError("");
  };

  const openConfirm = async () => {
    if (choice) return;
    if (identityGate) {
      goIdentity();
      return;
    }
    if (sanctionsBlocked) {
      setError(shownError || "Sanctions screening blocks this account from OTC.");
      return;
    }
    const waiting = waitingChoices
      .slice()
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
    if (waiting && waiting.lockApplied !== false) {
      resumeWaitingChoice(waiting);
      setError(
        `Request ${waiting.number || ""} is already locked. Finish or cancel it before starting another.`.trim()
      );
      return;
    }
    if (!typedPay) {
      setError("Enter how much you pay, then continue.");
      return;
    }
    if (limitError) {
      setError(limitError);
      return;
    }
    if (available != null && cmp(available, typedPay) < 0) {
      setError(`Insufficient ${payAsset || "spot"} balance.`);
      return;
    }
    let nextQuote = quote;
    if (!nextQuote || nextQuote.side !== side || cmp(nextQuote.payAmount, typedPay) !== 0) {
      const res = await OtcTradeApi.quote({ pairId, side, payAmount });
      if (!res || res.success === false || !res.data) {
        setQuote(null);
        setError(messageOf(res) || limitError || "The price could not be loaded.");
        return;
      }
      setError("");
      setQuote(res.data);
      nextQuote = res.data;
    }
    if (available != null && cmp(available, nextQuote.payAmount) < 0) {
      setError(`Insufficient ${nextQuote.payAsset || payAsset || "spot"} balance.`);
      return;
    }
    setPopup(true);
  };

  const submit = async () => {
    if (choice || !quote || submitting || submittingRef.current) return;
    if (identityGate) {
      goIdentity();
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const fresh = await OtcTradeApi.quote({ pairId, side, payAmount: quote.payAmount });
      if (!fresh || fresh.success === false || !fresh.data || !fresh.data.quoteId) {
        const text = messageOf(fresh);
        setError(text);
        setPopup(false);
        if (
          String(fresh?.code) === "KYC_REQUIRED" ||
          String(fresh?.code) === "KYB_REQUIRED" ||
          isIdentityGateError(text)
        ) {
          const toKyb =
            String(fresh?.code) === "KYB_REQUIRED" || /kyb|business verification/i.test(String(text || ""));
          goIdentity(toKyb);
        }
        return;
      }
      setQuote(fresh.data);
      const outcome = await runTransaction({
        scope: "otc-trade",
        label: "trade",
        keyPrefix: "otc",
        // The quote is refreshed on every attempt, so it is not part of what the user agreed to.
        details: { pairId, side, payAmount: quote.payAmount },
        send: (key) => OtcTradeApi.confirm(fresh.data.quoteId, key),
        isSuccess: (response) =>
          Boolean(response) && !(response instanceof Error) && response.success !== false && !response.kind,
        check: statusChecks.otcTrade,
        ids: { quoteId: fresh.data.quoteId },
        onConfirmed: () => {
          setPayAmount("");
          setGetInput("");
          setQuote(null);
          loadRequests();
        },
      });
      if (!isSettled(outcome)) {
        setPopup(false);
        return;
      }
      const res = outcome.result;
      if (outcome.status !== "success") {
        const text = messageOf(res);
        if (text) setError(text);
        setPopup(false);
        if (
          String(res?.code) === "KYC_REQUIRED" ||
          String(res?.code) === "KYB_REQUIRED" ||
          isIdentityGateError(text)
        ) {
          const toKyb =
            String(res?.code) === "KYB_REQUIRED" || /kyb|business verification/i.test(String(text || ""));
          goIdentity(toKyb);
        }
        return;
      }
      setChoice(res.data);
      setMustChoose(true);
      setDetailPath(res.data && res.data.category === "fiat" ? "dd" : "settlement");
      setDetails({
        destination: "spot",
        reference: "",
        purpose: "",
        payeeName: "",
        payeeConfirm: "",
        nameConfirmed: false,
      });
      setDetailError("");
      setPopup(false);
      setQuoteOpen(false);
      setPayAmount("");
      setGetInput("");
      setAmountSource("pay");
      setQuote(null);
      loadRequests();
      if (balanceAsset) {
        OtcTradeApi.balance(balanceAsset).then((bal) => {
          if (bal && bal.success !== false) setBalance(bal.data);
        });
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const pickPath = async (kind) => {
    if (!choice || submitting) return;
    const paperDd = kind === "dd" && receivesDraft(choice);
    const fiatToCrypto = kind === "dd" && !receivesDraft(choice);
    const offline = fiatToCrypto && details.destination === "wallet";
    const useSettlement = kind === "settlement" || (fiatToCrypto && !offline);
    const destination = paperDd || useSettlement ? "spot" : offline ? "wallet" : details.destination || "spot";
    const reference = String(details.reference || "").trim();
    const purpose = String(details.purpose || "").trim();
    const payeeName = String(details.payeeName || "").trim();
    const payeeConfirm = String(details.payeeConfirm || "").trim();
    if (paperDd) {
      if (String(choice.getAsset || "").toUpperCase() !== "AED") {
        setDetailError("A demand draft can only be issued in AED.");
        return;
      }
      const problems = [];
      if (!payeeName) problems.push("Enter the name to print on the demand draft.");
      else if (payeeName !== payeeConfirm) problems.push("Payee name and confirm payee name must match.");
      if (!details.nameConfirmed) problems.push("Confirm that the name on the demand draft is correct.");
      if (!purpose) problems.push("Enter the purpose of this payment.");
      if (problems.length) {
        setDetailError(problems.join(" "));
        return;
      }
    } else if (fiatToCrypto) {
      if (!purpose) {
        setDetailError("Enter the purpose of this trade.");
        return;
      }
      if (offline && !reference) {
        setDetailError("Enter the wallet address that should receive the crypto.");
        return;
      }
    } else if (destination !== "spot" && !reference) {
      setDetailError("Enter the account or wallet that should receive the amount.");
      return;
    }
    const id = choice._id || choice.id;
    const body = {
      destination,
      reference: destination === "spot" ? "" : reference,
      purpose,
      payeeName,
      payeeConfirm,
      nameConfirmed: Boolean(details.nameConfirmed),
    };
    setSubmitting(true);
    const res = useSettlement
      ? await OtcTradeApi.chooseSettlement(id, body)
      : await OtcTradeApi.chooseDd(id, body);
    setSubmitting(false);
    if (!res || res.success === false) {
      setDetailError(messageOf(res));
      return;
    }
    setMustChoose(false);
    setChoice(null);
    setDetailPath("");
    setDetailError("");
    setPopup(false);
    setPayAmount("");
    setGetInput("");
    setAmountSource("pay");
    setQuote(null);
    setError("");
    showTradeNotice(res.data);
    loadRequests();
    setQuoteOpen(false);
    NavigationService.navigate(OTC_HISTORY_SCREEN, { initialTab: "history" });
  };

  const onPayChange = (text) => {
    const next = sanitizeAmount(text, payDp);
    setAmountSource("pay");
    setGetInput("");
    setError("");
    setPayAmount(next);
  };

  const onGetChange = (text) => {
    const next = sanitizeAmount(text, getDp);
    setAmountSource("get");
    setGetInput(next);
    setError("");
    setPayAmount(payFromGet(pair, side, next));
  };

  const renderPair = ({ item: row }) => (
    <TouchableOpacity
      style={[styles.pairCard, { borderColor: palette.cardBorder, backgroundColor: palette.input }]}
      activeOpacity={0.85}
      onPress={() => openPair(row)}
    >
      <View style={styles.pairHead}>
        <CoinIcon
          coin={pairIconCoin(row)}
          style={styles.pairIcon}
          fallback={String(row.base || "").toUpperCase() === "USDT" ? tetherIcon : undefined}
        />
        <View style={styles.flex1}>
          <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 15 }}>{row.symbol}</AppText>
          <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
            {String(row.category || "").toLowerCase() === "fiat" ? "Fiat spot" : "Crypto"}
          </AppText>
        </View>
      </View>
      <View style={[styles.pairPriceRow, { borderTopColor: palette.line }]}>
        <AppText style={{ color: palette.muted, fontSize: 12 }}>Indicative Price</AppText>
        <AppText weight={BOLD} style={{ color: GOLD, fontSize: 15 }}>
          {formatPrice(sideRate(row, "SELL") || row.price)}
        </AppText>
      </View>
      <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 13, marginTop: 10 }}>
        Request Quote →
      </AppText>
    </TouchableOpacity>
  );

  const sheetPad = { paddingBottom: Math.max(insets.bottom, 16) + 8 };

  return (
    <View style={[styles.flex1, { backgroundColor: palette.page }]}>
      <SystemBars style={isDark ? "light" : "dark"} />
      <View style={[styles.header, { paddingTop: headerTop, backgroundColor: palette.page }]}>
        <TouchableOpacity
          style={styles.headerSide}
          onPress={() => NavigationService.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <FastImage source={back_ic} style={styles.backIcon} tintColor={palette.text} resizeMode="contain" />
        </TouchableOpacity>
        <View style={styles.headerCenter} pointerEvents="none">
          <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 17 }}>OTC Trade Desk</AppText>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} onPress={openHistory}>
            <FastImage source={historyIcon} style={styles.historyIcon} tintColor={palette.text} resizeMode="contain" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.flex1}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 28 }]}
      >
        <View style={styles.hero}>
          <AppText weight={BOLD} style={{ color: palette.text, fontSize: 24, lineHeight: 30 }}>
            Trade Large Crypto Orders with Confidence
          </AppText>
          <AppText style={{ color: palette.muted, fontSize: 14, marginTop: 8, lineHeight: 20 }}>
            Follow the OTC steps: choose a pair, request a quote, confirm the lock, then settle or create a demand draft.
          </AppText>
        </View>

        <View style={[styles.card, { borderColor: palette.cardBorder }]}>
          <OtcFlowSteps active={flowStep} palette={palette} />

          {waitingChoices.length ? (
            <View style={[styles.requiredBox, { backgroundColor: palette.goldSoft, borderColor: GOLD }]}>
              {waitingChoices.map((row) => {
                const copy = waitingStepCopy(row);
                return (
                  <View key={row._id || row.id || row.number} style={styles.requiredRow}>
                    <View style={styles.flex1}>
                      <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 12 }}>Action required</AppText>
                      <AppText style={{ color: palette.text, fontSize: 13, marginTop: 4, lineHeight: 18 }}>
                        {copy.body}
                      </AppText>
                    </View>
                    <TouchableOpacity
                      style={[styles.requiredBtn, { backgroundColor: GOLD }]}
                      onPress={() => openDetails(row.category === "fiat" ? "dd" : "settlement", row)}
                    >
                      <AppText weight={SEMI_BOLD} style={{ color: "#1B1B1B", fontSize: 12 }}>{copy.button}</AppText>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          ) : null}

          <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 16, marginTop: 4, marginBottom: 12 }}>
            Select a Trading Pair
          </AppText>

          <View style={[styles.tabs, { backgroundColor: palette.chip }]}>
            {[
              { key: "all", label: "All" },
              { key: "crypto", label: "Crypto" },
              { key: "fiat", label: "Fiat" },
            ].map((tab) => {
              const on = category === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  style={[styles.tab, on && { backgroundColor: GOLD }]}
                  onPress={() => {
                    setCategory(tab.key);
                    setPairQuery("");
                  }}
                >
                  <AppText weight={SEMI_BOLD} style={{ color: on ? "#1B1B1B" : palette.muted, fontSize: 13 }}>
                    {tab.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.searchBox, { borderColor: palette.inputBorder, backgroundColor: palette.input }]}>
            <TextInput
              value={pairQuery}
              onChangeText={setPairQuery}
              placeholder={
                category === "fiat"
                  ? "Search fiat pair..."
                  : category === "crypto"
                    ? "Search crypto pair..."
                    : "Search pair..."
              }
              placeholderTextColor={palette.muted}
              style={[styles.searchInput, { color: palette.text }]}
              autoCorrect={false}
              autoCapitalize="none"
            />
          </View>

          {pairsLoading && !deskPairs.length ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator color={GOLD} />
            </View>
          ) : !deskPairs.length ? (
            <View style={styles.emptyBox}>
              <AppText style={{ color: palette.muted, fontSize: 14, textAlign: "center" }}>{emptyPairMessage}</AppText>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {deskPairs.map((row) => (
                <View key={String(row.id)}>{renderPair({ item: row })}</View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Quote sheet */}
      <Modal visible={activeModal === "quote"} transparent animationType="slide" onRequestClose={closeQuotePopup}>
        <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <Pressable style={[styles.overlay, { backgroundColor: palette.overlay }]} onPress={closeQuotePopup} />
          <View style={[styles.sheet, { backgroundColor: palette.sheet }, sheetPad]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <SheetHeader
                title="Request a quote"
                hint={`Enter how much you pay for ${pair ? pair.symbol : "this pair"}, then continue to lock.`}
                onClose={closeQuotePopup}
                palette={palette}
              />
              <OtcFlowSteps active={flowStep} palette={palette} compact />
              <AmountRow
                label="You pay"
                rightLabel={`Balance ${available != null ? available : "0.00"} ·`}
                value={payAmount}
                onChangeText={onPayChange}
                asset={payAsset}
                pair={pair}
                palette={palette}
                onMax={() => {
                  if (available != null) {
                    setAmountSource("pay");
                    setGetInput("");
                    setPayAmount(available);
                  }
                }}
              />
              <TouchableOpacity
                style={[styles.swapBtn, { borderColor: palette.inputBorder, backgroundColor: palette.chip }]}
                onPress={() => {
                  setError("");
                  setPayAmount("");
                  setGetInput("");
                  setAmountSource("pay");
                  setQuote(null);
                  setSide((current) => (current === "BUY" ? "SELL" : "BUY"));
                }}
              >
                <AppText weight={BOLD} style={{ color: GOLD, fontSize: 16 }}>⇅</AppText>
              </TouchableOpacity>
              <AmountRow
                label="You get"
                rightLabel="Estimated"
                value={amountSource === "get" ? getInput : shownGet}
                onChangeText={onGetChange}
                asset={getAsset}
                pair={pair}
                palette={palette}
              />
              <View style={styles.metaRow}>
                <AppText style={{ color: palette.muted, fontSize: 12 }}>Indicative rate</AppText>
                <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 13, flex: 1, textAlign: "right" }}>
                  1 {pair?.base || pair?.symbol} = {formatPrice(sideRate(pair, side) || pair?.price)} {pair?.quote || ""}
                </AppText>
              </View>
              <View style={styles.metaRow}>
                <AppText style={{ color: palette.muted, fontSize: 12 }}>Price lock</AppText>
                <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 13 }}>On the next step</AppText>
              </View>
              {sizeHints ? (
                <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 4 }}>{sizeHints}</AppText>
              ) : null}
              {shortBalance ? (
                <AppText style={{ color: palette.danger, fontSize: 13, marginTop: 8 }}>
                  Insufficient {payAsset} spot balance.
                </AppText>
              ) : null}
              {limitError || (shownError && !identityGate && !identityPending) ? (
                <AppText style={{ color: palette.danger, fontSize: 13, marginTop: 8 }}>
                  {limitError || shownError}
                </AppText>
              ) : null}
              {identityPending ? (
                <View style={[styles.primaryBtn, { backgroundColor: GOLD, opacity: 0.7 }]}>
                  <AppText weight={SEMI_BOLD} style={styles.primaryBtnText}>Checking account…</AppText>
                </View>
              ) : identityGate ? (
                <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: GOLD }]} onPress={goIdentity}>
                  <AppText weight={SEMI_BOLD} style={styles.primaryBtnText}>{identityLabel}</AppText>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: GOLD }]} onPress={openConfirm}>
                  <AppText weight={SEMI_BOLD} style={styles.primaryBtnText}>Continue to confirm</AppText>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={openHistory} style={styles.linkBtn}>
                <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 14 }}>My trades →</AppText>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Confirm sheet */}
      <Modal
        visible={activeModal === "confirm"}
        transparent
        animationType="slide"
        onRequestClose={() => setPopup(false)}
      >
        <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <Pressable style={[styles.overlay, { backgroundColor: palette.overlay }]} onPress={() => setPopup(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.sheet }, sheetPad]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <SheetHeader
                title="Confirm OTC trade"
                hint="Check the pair and amounts. Nothing is locked until you confirm."
                onClose={closeQuotePopup}
                onBack={() => setPopup(false)}
                palette={palette}
              />
              <OtcFlowSteps active={flowStep} palette={palette} compact />
              <View style={[styles.confirmPair, { borderColor: palette.inputBorder, backgroundColor: palette.input }]}>
                <View style={styles.pairHead}>
                  <CoinIcon coin={pairIconCoin(quote?.pair || pair)} style={styles.pairIcon} />
                  <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 16 }}>
                    {(quote?.pair && quote.pair.symbol) || pair?.symbol || "—"}
                  </AppText>
                </View>
                <AppText weight={BOLD} style={{ color: GOLD, fontSize: 16 }}>
                  {formatPrice(sideRate(quote?.pair, quote?.side) || quote?.pair?.price || quote?.price)}
                </AppText>
              </View>
              <AmountRow
                label="You pay"
                value={String(quote?.payAmount || "")}
                asset={quote?.payAsset}
                pair={quote?.pair || pair}
                palette={palette}
                editable={false}
              />
              <View style={{ height: 10 }} />
              <AmountRow
                label="You get"
                value={String(quote?.getAmount || "")}
                asset={quote?.getAsset}
                pair={quote?.pair || pair}
                palette={palette}
                editable={false}
              />
              <AppText style={{ color: palette.muted, fontSize: 13, marginTop: 12, lineHeight: 18 }}>
                {quote?.payAmount} {quote?.payAsset} is locked in your spot wallet and cannot be used anywhere.
              </AppText>
              {shownError && !identityGate ? (
                <AppText style={{ color: palette.danger, fontSize: 13, marginTop: 8 }}>{shownError}</AppText>
              ) : null}
              {identityGate ? (
                <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: GOLD }]} onPress={goIdentity}>
                  <AppText weight={SEMI_BOLD} style={styles.primaryBtnText}>{identityLabel}</AppText>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: GOLD, opacity: submitting ? 0.7 : 1 }]}
                  disabled={submitting}
                  onPress={submit}
                >
                  <AppText weight={SEMI_BOLD} style={styles.primaryBtnText}>
                    {submitting ? "Submitting…" : "Submit"}
                  </AppText>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={openHistory} style={styles.linkBtn}>
                <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 14 }}>My trades →</AppText>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Choice / DD / Settlement sheet */}
      <Modal
        visible={activeModal === "choice"}
        transparent
        animationType="slide"
        onRequestClose={mustChoose ? closeDdPopup : closeChoice}
      >
        <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <Pressable
            style={[styles.overlay, { backgroundColor: palette.overlay }]}
            onPress={mustChoose ? closeDdPopup : closeChoice}
          />
          <View style={[styles.sheet, { backgroundColor: palette.sheet }, sheetPad]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {detailPath === "dd" && receivesDraft(choice) ? (
                <>
                  <SheetHeader
                    title="Demand draft"
                    hint="Your payment is already locked. Complete the demand draft below."
                    onClose={closeDdPopup}
                    palette={palette}
                  />
                  <OtcFlowSteps active={flowStep} palette={palette} compact />
                  <View style={[styles.summaryBox, { borderColor: palette.inputBorder, backgroundColor: palette.input }]}>
                    <View style={styles.spaceBetween}>
                      <AppText style={{ color: palette.muted, fontSize: 12 }}>
                        Request {choice?.number || ""}
                      </AppText>
                      <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 12 }}>Price locked</AppText>
                    </View>
                    <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 10 }}>Draft amount</AppText>
                    <AppText weight={BOLD} style={{ color: palette.text, fontSize: 20, marginTop: 2 }}>
                      {choice?.getAsset || "AED"} {formatGrouped(choice?.getAmount) || "0"}
                    </AppText>
                    {String(choice?.getAsset || "").toUpperCase() === "AED" ? (
                      <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 6, lineHeight: 17 }}>
                        {(() => {
                          const words = aedAmountInWords(choice?.getAmount);
                          return words ? words.charAt(0) + words.slice(1).toLowerCase() : "";
                        })()}
                      </AppText>
                    ) : null}
                    <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 10 }}>Pair</AppText>
                    <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 14 }}>
                      {choice?.pairSymbol || "—"}
                    </AppText>
                  </View>
                  <Field label="Payee name" palette={palette}>
                    <TextInput
                      value={details.payeeName}
                      onChangeText={(text) => setDetails((prev) => ({ ...prev, payeeName: text }))}
                      placeholder="Full name as it should be printed"
                      placeholderTextColor={palette.muted}
                      style={[styles.fieldInput, { color: palette.text, borderColor: palette.inputBorder, backgroundColor: palette.input }]}
                      autoCorrect={false}
                    />
                  </Field>
                  <Field label="Confirm payee name" palette={palette}>
                    <TextInput
                      value={details.payeeConfirm}
                      onChangeText={(text) => setDetails((prev) => ({ ...prev, payeeConfirm: text }))}
                      placeholder="Type the name again"
                      placeholderTextColor={palette.muted}
                      style={[styles.fieldInput, { color: palette.text, borderColor: palette.inputBorder, backgroundColor: palette.input }]}
                      autoCorrect={false}
                    />
                  </Field>
                  <AppText style={{ color: palette.muted, fontSize: 12, marginBottom: 10 }}>
                    The draft is printed exactly as you type it. Names must match.
                  </AppText>
                  <Field label="Purpose of payment" palette={palette}>
                    <TextInput
                      value={details.purpose}
                      onChangeText={(text) => setDetails((prev) => ({ ...prev, purpose: text }))}
                      placeholder="E.g. property purchase"
                      placeholderTextColor={palette.muted}
                      style={[styles.fieldInput, { color: palette.text, borderColor: palette.inputBorder, backgroundColor: palette.input }]}
                    />
                  </Field>
                  <View style={[styles.collectBox, { borderColor: palette.inputBorder, backgroundColor: palette.input }]}>
                    <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 14 }}>Office collection</AppText>
                    <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
                      Collect the draft in person from the AGCX office
                    </AppText>
                  </View>
                  <TouchableOpacity
                    style={styles.checkRow}
                    onPress={() => setDetails((prev) => ({ ...prev, nameConfirmed: !prev.nameConfirmed }))}
                    activeOpacity={0.8}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: details.nameConfirmed ? GOLD : palette.inputBorder,
                          backgroundColor: details.nameConfirmed ? GOLD : "transparent",
                        },
                      ]}
                    >
                      {details.nameConfirmed ? (
                        <AppText weight={BOLD} style={{ color: "#1B1B1B", fontSize: 12 }}>✓</AppText>
                      ) : null}
                    </View>
                    <AppText style={{ color: palette.text, fontSize: 13, flex: 1, lineHeight: 18 }}>
                      I have checked the payee name. It will be printed on the demand draft exactly as entered.
                    </AppText>
                  </TouchableOpacity>
                  {detailError ? (
                    <AppText style={{ color: palette.danger, fontSize: 13, marginTop: 8 }}>{detailError}</AppText>
                  ) : null}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: GOLD, opacity: submitting ? 0.7 : 1 }]}
                    disabled={submitting}
                    onPress={() => pickPath("dd")}
                  >
                    <AppText weight={SEMI_BOLD} style={styles.primaryBtnText}>
                      {submitting ? "Sending…" : "Create demand draft"}
                    </AppText>
                  </TouchableOpacity>
                </>
              ) : detailPath === "dd" ? (
                <>
                  <SheetHeader
                    title="Step 4 · Choose how to receive crypto"
                    hint={`Request ${choice?.number} stays locked. Spot goes to settlement; offline uses a separate send workflow.`}
                    onClose={mustChoose ? closeDdPopup : closeChoice}
                    palette={palette}
                  />
                  <OtcFlowSteps active={flowStep} palette={palette} compact />
                  <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 13, marginBottom: 8 }}>
                    Receive crypto to
                  </AppText>
                  <TouchableOpacity
                    style={[
                      styles.radioRow,
                      {
                        borderColor: details.destination !== "wallet" ? GOLD : palette.inputBorder,
                        backgroundColor: palette.input,
                      },
                    ]}
                    onPress={() => setDetails((prev) => ({ ...prev, destination: "spot", reference: "" }))}
                  >
                    <AppText style={{ color: palette.text, fontSize: 14 }}>Spot wallet (settlement)</AppText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.radioRow,
                      {
                        borderColor: details.destination === "wallet" ? GOLD : palette.inputBorder,
                        backgroundColor: palette.input,
                      },
                    ]}
                    onPress={() => setDetails((prev) => ({ ...prev, destination: "wallet" }))}
                  >
                    <AppText style={{ color: palette.text, fontSize: 14 }}>Offline / external wallet</AppText>
                  </TouchableOpacity>
                  {details.destination === "wallet" ? (
                    <Field label="Wallet address" palette={palette}>
                      <TextInput
                        value={details.reference}
                        onChangeText={(text) => setDetails((prev) => ({ ...prev, reference: text }))}
                        placeholder="Address that should receive the crypto"
                        placeholderTextColor={palette.muted}
                        style={[styles.fieldInput, { color: palette.text, borderColor: palette.inputBorder, backgroundColor: palette.input }]}
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    </Field>
                  ) : null}
                  <Field label="Purpose" palette={palette}>
                    <TextInput
                      value={details.purpose}
                      onChangeText={(text) => setDetails((prev) => ({ ...prev, purpose: text }))}
                      placeholder="Why this trade"
                      placeholderTextColor={palette.muted}
                      style={[styles.fieldInput, { color: palette.text, borderColor: palette.inputBorder, backgroundColor: palette.input }]}
                    />
                  </Field>
                  {detailError ? (
                    <AppText style={{ color: palette.danger, fontSize: 13, marginTop: 8 }}>{detailError}</AppText>
                  ) : null}
                  <View style={styles.footerRow}>
                    {!mustChoose ? (
                      <TouchableOpacity
                        style={[styles.secondaryBtn, { borderColor: palette.inputBorder }]}
                        disabled={submitting}
                        onPress={closeChoice}
                      >
                        <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 14 }}>Back</AppText>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        styles.flex1,
                        { backgroundColor: GOLD, opacity: submitting ? 0.7 : 1, marginTop: 0 },
                      ]}
                      disabled={submitting}
                      onPress={() => pickPath(detailPath || "dd")}
                    >
                      <AppText weight={SEMI_BOLD} style={styles.primaryBtnText}>
                        {submitting
                          ? "Sending…"
                          : details.destination === "wallet"
                            ? "Submit offline receive"
                            : "Send for settlement"}
                      </AppText>
                    </TouchableOpacity>
                  </View>
                </>
              ) : (
                <>
                  <SheetHeader
                    title="Settlement"
                    hint="Your payment is already locked. Send this trade for settlement."
                    onClose={closeDdPopup}
                    palette={palette}
                  />
                  <OtcFlowSteps active={flowStep} palette={palette} compact />
                  <View style={[styles.summaryBox, { borderColor: palette.inputBorder, backgroundColor: palette.input }]}>
                    <View style={styles.spaceBetween}>
                      <AppText style={{ color: palette.muted, fontSize: 12 }}>
                        Request {choice?.number || ""}
                      </AppText>
                      <AppText weight={SEMI_BOLD} style={{ color: GOLD, fontSize: 12 }}>Price locked</AppText>
                    </View>
                    <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 10 }}>You pay</AppText>
                    <AppText weight={BOLD} style={{ color: palette.text, fontSize: 18 }}>
                      {formatGrouped(choice?.payAmount) || "0"} {choice?.payAsset}
                    </AppText>
                    <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 10 }}>You get</AppText>
                    <AppText weight={BOLD} style={{ color: palette.text, fontSize: 18 }}>
                      {formatGrouped(choice?.getAmount) || "0"} {choice?.getAsset}
                    </AppText>
                  </View>
                  <View style={[styles.collectBox, { borderColor: palette.inputBorder, backgroundColor: palette.input }]}>
                    <AppText weight={SEMI_BOLD} style={{ color: palette.text, fontSize: 14 }}>Spot wallet</AppText>
                    <AppText style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>
                      Credited once settlement completes
                    </AppText>
                  </View>
                  <Field label="Purpose (optional)" palette={palette}>
                    <TextInput
                      value={details.purpose}
                      onChangeText={(text) => setDetails((prev) => ({ ...prev, purpose: text }))}
                      placeholder="E.g. treasury rebalancing"
                      placeholderTextColor={palette.muted}
                      style={[styles.fieldInput, { color: palette.text, borderColor: palette.inputBorder, backgroundColor: palette.input }]}
                    />
                  </Field>
                  {detailError ? (
                    <AppText style={{ color: palette.danger, fontSize: 13, marginTop: 8 }}>{detailError}</AppText>
                  ) : null}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: GOLD, opacity: submitting ? 0.7 : 1 }]}
                    disabled={submitting}
                    onPress={() => pickPath("settlement")}
                  >
                    <AppText weight={SEMI_BOLD} style={styles.primaryBtnText}>
                      {submitting ? "Sending…" : "Send for settlement"}
                    </AppText>
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

function Field({ label, palette, children }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <AppText style={{ color: palette.muted, fontSize: 12, marginBottom: 6 }}>{label}</AppText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  headerSide: { width: 40, alignItems: "flex-start", justifyContent: "center" },
  headerCenter: { flex: 1, alignItems: "center" },
  headerActions: { width: 40, alignItems: "flex-end", justifyContent: "center" },
  backIcon: { width: 22, height: 22 },
  historyIcon: { width: 22, height: 22 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 8 },
  hero: { marginBottom: 16 },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    padding: 14,
  },
  flowSteps: { marginBottom: 14 },
  flowStepsCompact: { marginBottom: 10 },
  flowTrack: { flexDirection: "row", alignItems: "flex-start" },
  flowItem: { alignItems: "center", width: 64 },
  flowNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  flowConnector: { flex: 1, height: 2, marginTop: 11, marginHorizontal: 2 },
  requiredBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  requiredRow: { gap: 10 },
  requiredBtn: {
    alignSelf: "flex-start",
    marginTop: 10,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  tabs: {
    flexDirection: "row",
    borderRadius: 10,
    padding: 3,
    marginBottom: 10,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 8,
  },
  searchBox: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchInput: {
    height: 42,
    fontSize: 14,
    padding: 0,
  },
  emptyBox: {
    paddingVertical: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  pairCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  pairHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  pairIcon: { width: 36, height: 36, borderRadius: 18 },
  pairPriceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  overlay: { flex: 1 },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "92%",
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  sheetTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  amountRow: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  amountRowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  rowRight: { flexDirection: "row", alignItems: "center" },
  amountRowMain: {
    flexDirection: "row",
    alignItems: "center",
  },
  amountInput: {
    flex: 1,
    fontSize: 22,
    fontWeight: "600",
    padding: 0,
    marginRight: 8,
  },
  assetChip: { flexDirection: "row", alignItems: "center", gap: 6 },
  assetIcon: { width: 18, height: 18, borderRadius: 9 },
  swapBtn: {
    alignSelf: "center",
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 8,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 10,
    gap: 10,
  },
  primaryBtn: {
    marginTop: 16,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
  },
  primaryBtnText: { color: "#1B1B1B", fontSize: 15 },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  linkBtn: { alignItems: "center", marginTop: 14, marginBottom: 8 },
  confirmPair: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  summaryBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  spaceBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  fieldInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 12 : 8,
    fontSize: 14,
  },
  collectBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 4,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  radioRow: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 16,
  },
});

export default OtcTrade;
