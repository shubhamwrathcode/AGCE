import React, { useMemo, useEffect, useState, useRef } from "react";
import { View, ScrollView, StyleSheet, TouchableOpacity, Linking, Clipboard, ActivityIndicator, Animated } from "react-native";
import { useRoute } from "@react-navigation/native";
import { AppSafeAreaView, AppText, Toolbar, SEMI_BOLD, TWELVE, TEN, FOURTEEN, BOLD, MEDIUM, THIRTEEN, ELEVEN, Button, EIGHTEEN } from "../../shared";
import { colors } from "../../theme/colors";
import { useTheme } from "../../hooks/useTheme";
import FastImage from "react-native-fast-image";
import { back_ic, copyIcon, externalLinkIcon, CREATE_TICKET_ICON } from "../../helper/ImageAssets";
import moment from "moment";
import NavigationService from "../../navigation/NavigationService";
import { CREATE_TICKET_SCREEN, WALLET_WITHDRAW_SCREEN, WITHDRAWAL_DECLARATION_SCREEN } from "../../navigation/routes";
import { withdrawNeedsRecipientConfirm } from "../../helper/withdrawalDeclaration";
import { buildWithdrawHistorySteps, extractWithdrawalHistoryList, formatWithdrawHistoryStatus, isWithdrawAwaitingAdmin, withdrawHistoryOutcomeTone } from "../../helper/withdrawHistoryMap";
import { formatWithdrawAmountDisplay, CHAIN_FULL_NAMES, WITHDRAW_NETWORK_LABELS, getActiveWithdrawChainKeys } from "../../helper/walletChainHelpers";
import { showError, showSuccess } from "../../helper/logger";
import { useDispatch } from "react-redux";
import { useAppSelector } from "../../store/hooks";
import { buildCoinImageUri } from "../../helper/coinIconUrl";
import { getUserMainWallet, getWithdrawActiveCoins, verifyWithdraw } from "../../actions/walletActions";
import { appOperation } from "../../appOperation";

function resolveAgainNetwork(coin, rawNetwork, tokenAssetId) {
  const raw = String(rawNetwork || "").trim().toUpperCase();
  const keys = getActiveWithdrawChainKeys(coin);
  const aliases = { BSC: "BEP20", BNB: "BEP20", ETH: "ERC20", TRX: "TRC20", BEP20: "BEP20", ERC20: "ERC20", TRC20: "TRC20" };
  const preferred = raw && raw !== "—" ? (aliases[raw] || raw) : "";
  if (preferred && keys.includes(preferred)) return preferred;
  if (raw && keys.includes(raw)) return raw;
  const token = String(tokenAssetId || "").trim().toUpperCase();
  if (token && coin?.token_asset_ids && typeof coin.token_asset_ids === "object") {
    const match = Object.entries(coin.token_asset_ids).find(([, value]) => String(value || "").trim().toUpperCase() === token);
    if (match?.[0] && keys.includes(match[0])) return match[0];
  }
  if (!keys.length && preferred) return preferred;
  return "";
}

function nestedId(value) {
  if (value == null || value === "") return "";
  if (typeof value === "object") {
    return nestedId(value._id ?? value.id ?? value.currency_id ?? value.currencyId);
  }
  const text = String(value).trim();
  if (!text || text === "[object Object]" || text.startsWith("w-")) return "";
  return text;
}

const OBJECT_ID = /^[a-f\d]{24}$/i;

function objectId(value) {
  const id = nestedId(value);
  return OBJECT_ID.test(id) ? id : "";
}

function cancelIdsFromRow(row) {
  return {
    _id: objectId(row?._id) || objectId(row?.withdrawal_id) || objectId(row?.withdrawalId) || objectId(row?.id),
    currency_id: objectId(row?.currency_id) || objectId(row?.currencyId) || objectId(row?.currency) || objectId(row?.coin_id) || objectId(row?.coinId),
  };
}

function sameText(a, b) {
  const left = String(a || "").trim().toLowerCase();
  const right = String(b || "").trim().toLowerCase();
  return Boolean(left) && left === right;
}

function findListedWithdrawal(rows, item) {
  const wantId = objectId(item?._id) || objectId(item?.id);
  if (wantId) {
    const byId = rows.find((row) => objectId(row?._id) === wantId || objectId(row?.id) === wantId);
    if (byId) return byId;
  }
  const address = item?.addressFull || item?.withdrawal_address || item?.address || item?.to_address || "";
  const amount = item?.amount ?? item?.withdrawal_amount ?? "";
  return rows.find((row) => {
    const rowAddress = row?.withdrawal_address || row?.address || row?.to_address || "";
    const rowAmount = row?.amount ?? row?.withdrawal_amount ?? "";
    return sameText(address, rowAddress) && String(amount) !== "" && String(rowAmount) === String(amount);
  });
}

function apiErrorMessage(value, fallback) {
  if (typeof value === "string" && value.trim() && !value.trim().startsWith("<")) return value.trim();
  const nested = value?.data && typeof value.data === "object" ? value.data : null;
  const message = value?.message || value?.msg || value?.error || nested?.message || nested?.msg;
  if (Array.isArray(message)) {
    const text = message.map((part) => (typeof part === "string" ? part : part?.message || "")).filter(Boolean).join(", ");
    if (text) return text;
  }
  if (typeof message === "string" && message.trim() && !message.trim().startsWith("<")) return message.trim();
  if (typeof value?.code === "number") return `${fallback} (${value.code})`;
  return fallback;
}

const STEP_LINE_HEIGHT = 40;

function statusLineColor(tone) {
  if (tone === "success") return "#00C087";
  if (tone === "danger") return "#DC2626";
  if (tone === "pending") return "#F3C27A";
  return "#D1D5DB";
}

function StatusStepTrack({ isLast, dotColor, lineColor, blink }) {
  const draw = useRef(new Animated.Value(isLast ? 1 : 0)).current;
  const shadowPulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isLast) return undefined;
    draw.setValue(0);
    const anim = Animated.timing(draw, {
      toValue: 1,
      duration: 900,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [draw, isLast, lineColor]);

  useEffect(() => {
    if (!blink) {
      shadowPulse.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.timing(shadowPulse, {
        toValue: 1,
        duration: 1200,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [blink, shadowPulse]);

  return (
    <View style={styles.stepTrack}>
      <View style={styles.stepDotWrap}>
        {blink ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.stepDotHalo,
              {
                backgroundColor: dotColor,
                opacity: shadowPulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 0.18] }),
                transform: [{
                  scale: shadowPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }),
                }],
              },
            ]}
          />
        ) : null}
        <View style={[styles.stepDot, { backgroundColor: dotColor }]} />
      </View>
      {!isLast ? (
        <View style={styles.stepLineClip}>
          <Animated.View
            style={[
              styles.stepLineFill,
              {
                backgroundColor: lineColor,
                transform: [{
                  translateY: draw.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-STEP_LINE_HEIGHT, 0],
                  }),
                }],
              },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

function withdrawStatusTone(label) {
  const t = String(label || "").toLowerCase();
  if (!t || t === "—") return "neutral";
  if (/(rejected|reject|declin|denied|failed|fail|cancel|canceled|error|expired)/i.test(t)) return "danger";
  if (/(completed|confirmed|success|succeed|done)/i.test(t)) return "success";
  if (/(pending|processing|confirming|in progress|queued|await|review)/i.test(t)) return "pending";
  return "info";
}

function resolveTxExplorerUrl(network, txid) {
  const n = (network || "").toLowerCase();
  if (n.includes("bsc") || n.includes("bep")) return `https://bscscan.com/tx/${txid}`;
  if (n.includes("trc") || n.includes("tron")) return `https://tronscan.org/#/transaction/${txid}`;
  return `https://etherscan.io/tx/${txid}`;
}

function resolveAddressExplorerUrl(network, address) {
  const n = (network || "").toLowerCase();
  if (n.includes("bsc") || n.includes("bep")) return `https://bscscan.com/address/${address}`;
  if (n.includes("trc") || n.includes("tron")) return `https://tronscan.org/#/address/${address}`;
  return `https://etherscan.io/address/${address}`;
}

/** On-chain hash only. Internal ids stay a reference and do not open an explorer. */
function withdrawHistoryTxExplorerEligible(tx) {
  const s = String(tx || "").trim();
  if (!s || s === "—") return false;
  if (/^0x[a-fA-F0-9]{64}$/.test(s)) return true;
  if (/^[a-fA-F0-9]{64}$/.test(s)) return true;
  return false;
}

export default function WithdrawalDetailPage() {
  const route = useRoute();
  const { colors: themeColors, isDark } = useTheme();
  const { item, isAddress } = route.params || {};
  // console.log("My Item here",item)

  const dispatch = useDispatch();
  const [cancelBusy, setCancelBusy] = useState(false);
  const withdrawActiveCoins = useAppSelector((state) => state.wallet.withdrawActiveCoins);
  const withdrawCoinsList = useMemo(() => (Array.isArray(withdrawActiveCoins) ? withdrawActiveCoins : []), [withdrawActiveCoins]);

  useEffect(() => {
    if (withdrawCoinsList.length === 0) {
      dispatch(getWithdrawActiveCoins());
    }
  }, []);

  const needsRecipientConfirm = Boolean(isAddress) && withdrawNeedsRecipientConfirm(item);
  const awaitingAdmin = Boolean(isAddress) && isWithdrawAwaitingAdmin(item);
  const statusRaw = [item?.status, item?.transaction_status, item?.state, item?.withdrawal_status, item?.statusLabel]
    .find((value) => value != null && value !== "" && typeof value !== "object") ?? "";
  const status = !isAddress
    ? (item?.status === 1 ? "Completed" : "Pending")
    : formatWithdrawHistoryStatus(statusRaw, { awaitingAdmin });

  const statusKey = String(statusRaw || status).toUpperCase().replace(/[\s-]+/g, "_");
  const stepperTone = !isAddress
    ? (item?.status === 1 ? "success" : "pending")
    : withdrawHistoryOutcomeTone(statusKey);
  const tone = stepperTone === "pending" ? withdrawStatusTone(status) : stepperTone;
  const statusColor = tone === 'success' ? '#16A34A' : tone === 'danger' ? '#DC2626' : tone === 'pending' ? '#B45309' : themeColors.text;
  const stepAccent = stepperTone === 'success' ? '#00C087' : stepperTone === 'danger' ? '#DC2626' : stepperTone === 'pending' ? '#B45309' : '#64748B';

  const dateStr = moment(item.created_at || item.createdAt || item.updatedAt).format("D/M/YYYY, HH:mm:ss");

  const currencySymbol = item?.short_name || item?.currency || item?.coin || "—";
  const amount = isAddress
    ? (item.amount ?? item.total_amount ?? item.net_amount ?? item.totalAmount ?? item.netAmount ?? item.quantity ?? item.net_total ?? 0)
    : (item.amount ?? item.total_amount ?? item.totalAmount ?? item.quantity ?? 0);

  const fee = item?.fee ?? item?.tx_fee ?? item?.network_fee ?? 0;

  const coinObj = useMemo(() => {
    const sym = String(currencySymbol).toUpperCase();
    return withdrawCoinsList.find(c =>
      String(c.short_name || c.coin || c.currency || "").toUpperCase() === sym
    );
  }, [currencySymbol, withdrawCoinsList]);

  const coinIconUrl = buildCoinImageUri(coinObj);

  const resolveNetworkLabel = (itm) => {
    if (!itm) return "—";
    const apiLabel = itm.chain_full_name || itm.networkLabel || itm.network_name;
    if (apiLabel && apiLabel !== "—") return apiLabel;

    const code = String(itm.network || itm.chain || "").toUpperCase();
    if (!code) return "—";

    const coinSym = String(itm.currency || itm.short_name || itm.coin || "").toUpperCase();
    const coinObj = withdrawCoinsList.find(c =>
      String(c.short_name || c.coin || "").toUpperCase() === coinSym
    );
    if (coinObj?.chain_full_names?.[code]) {
      return coinObj.chain_full_names[code];
    }
    return CHAIN_FULL_NAMES[code] || WITHDRAW_NETWORK_LABELS[code] || code;
  };

  const networkLabel = isAddress ? resolveNetworkLabel(item) : "Internal Transfer";
  const recipient = isAddress
    ? (item.addressFull || item.address || item.to_address || item.destAddress || "—")
    : (item.to_user_id || item.recipient || item.toUser || item.to_username || "—");
  const txId = item.txFull || item.txDisplay || item.txid || item.txId || item.transaction_id || item.tx_id || item.tx_hash || item.transaction_hash || item.hash || item.tx || (isAddress ? "" : (item._id || item.id || ""));


  const hasAddr = Boolean(recipient && recipient !== "—");
  const hasTx = Boolean(txId && txId !== "—");
  const txEligible = typeof item?.txExplorerEligible === "boolean"
    ? item.txExplorerEligible
    : withdrawHistoryTxExplorerEligible(txId);
  const addressUnverified = item?.addressUnverified === true || item?.address_unverified === true;
  const networkCode = item?.network || item?.chain;
  const addrHref = isAddress && hasAddr ? resolveAddressExplorerUrl(networkCode, recipient) : null;
  const txHref = isAddress && hasTx && txEligible ? resolveTxExplorerUrl(networkCode, txId) : null;

  const steps = isAddress
    ? buildWithdrawHistorySteps({
        created: item?.createdAt || item?.created_at || item?.time || item?.date,
        updated: item?.updatedAt || item?.updated_at,
        statusUpper: statusKey,
        statusLabel: status,
        awaitingAdmin,
      })
    : [
        { title: "Withdrawal request submitted", time: dateStr, emphasized: false },
        tone === "success"
          ? { title: "Transfer completed", time: dateStr, emphasized: true }
          : tone === "danger"
            ? { title: /reject/i.test(String(item?.status || status)) ? "Withdrawal rejected" : "Withdrawal failed", time: dateStr, emphasized: true }
            : { title: "Processing", subtitle: "You will receive an email when this withdrawal completes.", time: dateStr, emphasized: true },
      ];

  const onCancelWithdrawal = async () => {
    if (!awaitingAdmin || cancelBusy) {
      if (!awaitingAdmin) showError("This withdrawal can no longer be cancelled.");
      return;
    }
    let body = cancelIdsFromRow(item);
    if (!body._id || !body.currency_id) {
      try {
        const listed = await appOperation.customer.get_wallet_withdrawals_v1({ skip: 0, limit: 50 });
        const match = findListedWithdrawal(extractWithdrawalHistoryList(listed), item);
        const listedIds = cancelIdsFromRow(match);
        body = {
          _id: listedIds._id || body._id,
          currency_id: listedIds.currency_id || body.currency_id,
        };
      } catch {
        /* The history row ids are still used when the list call fails. */
      }
    }
    if (!body._id || !body.currency_id) {
      showError("Cannot cancel: missing withdrawal id.");
      return;
    }
    setCancelBusy(true);
    try {
      const res = await appOperation.customer.cancel_user_withdrawal({
        _id: body._id,
        currency_id: body.currency_id,
      });
      if (res?.success) {
        showSuccess(res?.message || "Withdrawal cancelled. Funds returned to your wallet.");
        await dispatch(verifyWithdraw({ skip: 0, limit: 20 }));
        dispatch(getUserMainWallet("main"));
        NavigationService.goBack();
        return;
      }
      showError(apiErrorMessage(res, "Could not cancel this withdrawal."));
    } catch (e) {
      showError(apiErrorMessage(e, "Could not cancel this withdrawal."));
    } finally {
      setCancelBusy(false);
    }
  };

  const onWithdrawAgain = async () => {
    const symbol = String(currencySymbol || "").trim().toUpperCase();
    let coins = withdrawCoinsList;
    if (!coins.length) {
      const loaded = await dispatch(getWithdrawActiveCoins());
      if (Array.isArray(loaded)) coins = loaded;
    }
    const coin = coins.find((c) => String(c.short_name || c.coin || c.currency || "").toUpperCase() === symbol);
    const network = resolveAgainNetwork(
      coin,
      item?.chain || item?.network || item?.rawChain,
      item?.tokenAssetId || item?.token_asset_id
    );
    NavigationService.navigate(WALLET_WITHDRAW_SCREEN, {
      data: coin || (symbol && symbol !== "—" ? { short_name: symbol } : {}),
      withdrawTo: "address",
      network,
      address: hasAddr ? String(recipient).trim() : "",
      againAt: Date.now(),
    });
  };

  const truncateMid = (s) => {
    if (!s || s === "—") return "—";
    if (s.length <= 20) return s;
    return `${s.slice(0, 10)}...${s.slice(-8)}`;
  };

  const Row = ({ label, value, right }) => (
    <View style={[styles.row, { borderBottomColor: isDark ? themeColors.border : '#EEE' }]}>
      <AppText type={FOURTEEN} weight={MEDIUM} style={{ color: isDark ? "#8E8E93" : "#666666" }}>{label}</AppText>
      <View style={styles.rowRight}>
        {typeof value === 'string' ? (
          <AppText type={FOURTEEN} weight={MEDIUM} numberOfLines={1} ellipsizeMode="middle" style={{ color: themeColors.text, flexShrink: 1 }}>{value}</AppText>
        ) : (
          value
        )}
        {right ? <View style={styles.rowActions}>{right}</View> : null}
      </View>

    </View>
  );

  return (
    <AppSafeAreaView style={{ flex: 1, backgroundColor: themeColors.background }}>
      <View style={[styles.header, { borderBottomColor: isDark ? themeColors.border : '#EEE' }]}>
        <TouchableOpacity onPress={() => NavigationService.goBack()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <FastImage source={back_ic} style={{ width: 18, height: 18 }} resizeMode="contain" tintColor={themeColors.text} />
        </TouchableOpacity>
        <AppText type={EIGHTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>Withdrawal Details</AppText>
        <View style={{ width: 18, height: 18 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.stepper}>
          {steps.map((s, i, arr) => {
            const isLast = i === arr.length - 1;
            const dotOn = !isLast || stepperTone === "success" || stepperTone === "danger" || needsRecipientConfirm;
            const dotColor = isLast ? (dotOn ? stepAccent : "#D1D5DB") : "#00C087";
            return (
              <View key={`${item?.id || item?._id || "step"}-${i}`} style={styles.stepRow}>
                <StatusStepTrack
                  isLast={isLast}
                  dotColor={dotColor}
                  lineColor={statusLineColor(stepperTone)}
                  blink={isLast && (stepperTone === "pending" || stepperTone === "success" || stepperTone === "danger")}
                />
                <View style={{ flex: 1 }}>
                  <AppText
                    type={FOURTEEN}
                    weight={s.emphasized ? BOLD : MEDIUM}
                    style={{ color: s.emphasized || !isLast ? themeColors.text : themeColors.secondaryText }}
                  >
                    {s.title}
                  </AppText>
                  {s.subtitle ? (
                    <AppText type={TWELVE} weight={MEDIUM} style={{ color: themeColors.secondaryText, marginTop: 4 }}>
                      {s.subtitle}
                    </AppText>
                  ) : null}
                  {s.time ? (
                    <AppText type={TWELVE} weight={MEDIUM} style={{ color: themeColors.secondaryText, marginTop: 4 }}>
                      {s.time}
                    </AppText>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>

        <AppText type={TWELVE} weight={MEDIUM} style={[styles.note, { color: tone === "danger" ? "#DC2626" : themeColors.secondaryText }]}>
          {tone === "danger"
            ? "This withdrawal did not succeed. You can try again from your wallet; if anything looks wrong, contact support with below address."
            : tone === "success"
              ? "Your withdrawal has completed. You should see funds at the destination address."
              : "Please note that you will receive an email once it is completed."}
        </AppText>

        {needsRecipientConfirm ? (
          <Button
            containerStyle={styles.confirmBtn}
            onPress={() =>
              NavigationService.navigate(WITHDRAWAL_DECLARATION_SCREEN, {
                withdrawalId: item?.id || item?._id,
                row: item,
              })
            }
          >
            Confirm recipient
          </Button>
        ) : null}

        <TouchableOpacity onPress={() => NavigationService.navigate(CREATE_TICKET_SCREEN)} style={styles.linkRow}>
          <AppText type={ELEVEN} weight={SEMI_BOLD} style={{ color: colors.orangeTheme }}>Report Scam</AppText>
        </TouchableOpacity>

        <View style={[styles.card, { borderColor: isDark ? themeColors.border : '#EEE' }]}>
          <Row label="Status" value={<AppText type={FOURTEEN} weight={BOLD} style={{ color: statusColor }}>{status}</AppText>} />
          <Row label="Date" value={dateStr} />
          <Row label="Source" value={item?.source || "Main Wallet"} />
          <Row label="Coin" value={
            <View style={styles.coinRow}>
              <View style={styles.coinIcon}>
                {coinIconUrl ? (
                  <FastImage source={{ uri: coinIconUrl }} style={styles.coinImg} resizeMode="contain" />
                ) : (
                  <AppText type={TEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>{String(currencySymbol).slice(0, 2).toUpperCase()}</AppText>
                )}
              </View>
              <AppText type={FOURTEEN} weight={BOLD} style={{ color: themeColors.text }}>{currencySymbol}</AppText>
            </View>
          } />

          <Row label="Withdraw amount" value={`${formatWithdrawAmountDisplay(amount)}`} />
          <Row label="Network fee" value={`${formatWithdrawAmountDisplay(fee)}`} />

          <Row
            label={isAddress ? "Address" : "Recipient"}
            value={
              <View style={styles.addrValue}>
                <AppText type={FOURTEEN} weight={MEDIUM} numberOfLines={1} ellipsizeMode="middle" style={{ color: themeColors.text, flexShrink: 1 }}>
                  {truncateMid(recipient)}
                </AppText>
                {addressUnverified ? (
                  <View style={styles.unverifiedBadge}>
                    <AppText type={TEN} weight={BOLD} style={{ color: "#B45309" }}>Unverified</AppText>
                  </View>
                ) : null}
              </View>
            }
            right={
              <>
                <TouchableOpacity
                  disabled={!hasAddr}
                  onPress={() => { if (!hasAddr) return; Clipboard.setString(recipient); showSuccess("Address copied"); }}
                  style={[styles.iconBtn, !hasAddr && styles.iconBtnDisabled]}
                >
                  <FastImage source={copyIcon} style={styles.icon} resizeMode="contain" tintColor={themeColors.secondaryText} />
                </TouchableOpacity>
                {isAddress ? (
                  <TouchableOpacity
                    disabled={!addrHref}
                    onPress={() => { if (addrHref) Linking.openURL(addrHref); }}
                    style={[styles.iconBtn, !addrHref && styles.iconBtnDisabled]}
                  >
                    <FastImage source={externalLinkIcon} style={styles.icon} resizeMode="contain" tintColor={themeColors.secondaryText} />
                  </TouchableOpacity>
                ) : null}
              </>
            }
          />

          <Row label="Network" value={networkLabel} />

          <Row
            label="TxID"
            value={
              <View style={styles.addrValue}>
                <AppText type={FOURTEEN} weight={MEDIUM} numberOfLines={1} ellipsizeMode="middle" style={{ color: themeColors.text, flexShrink: 1 }}>
                  {truncateMid(txId || "—")}
                </AppText>
                {hasTx && !txEligible ? (
                  <View style={styles.refBadge}>
                    <AppText type={TEN} weight={BOLD} style={{ color: themeColors.secondaryText }}>Reference</AppText>
                  </View>
                ) : null}
              </View>
            }
            right={
              <>
                <TouchableOpacity
                  disabled={!hasTx}
                  onPress={() => { if (!hasTx) return; Clipboard.setString(txId); showSuccess("TxID copied"); }}
                  style={[styles.iconBtn, !hasTx && styles.iconBtnDisabled]}
                >
                  <FastImage source={copyIcon} style={styles.icon} resizeMode="contain" tintColor={themeColors.secondaryText} />
                </TouchableOpacity>
                {isAddress ? (
                  <TouchableOpacity
                    disabled={!txHref}
                    onPress={() => { if (txHref) Linking.openURL(txHref); }}
                    style={[styles.iconBtn, !txHref && styles.iconBtnDisabled]}
                  >
                    <FastImage source={externalLinkIcon} style={styles.icon} resizeMode="contain" tintColor={themeColors.secondaryText} />
                  </TouchableOpacity>
                ) : null}
              </>
            }
          />
        </View>

        <TouchableOpacity onPress={() => NavigationService.navigate(CREATE_TICKET_SCREEN)} style={styles.chatRow}>
          <AppText type={TWELVE} style={{ color: colors.orangeTheme }}>Need help? Chat with us</AppText>
        </TouchableOpacity>

        {awaitingAdmin ? (
          <TouchableOpacity
            activeOpacity={0.85}
            style={[styles.cancelWithdrawBtn, cancelBusy && styles.cancelWithdrawBtnBusy]}
            disabled={cancelBusy}
            onPress={() => void onCancelWithdrawal()}
          >
            {cancelBusy ? (
              <ActivityIndicator size="small" color="#C45C5C" />
            ) : (
              <AppText weight={SEMI_BOLD} style={styles.cancelWithdrawText}>Cancel withdrawal</AppText>
            )}
          </TouchableOpacity>
        ) : null}

        {isAddress ? (
          <TouchableOpacity
            activeOpacity={0.85}
            style={[styles.againBtn, { backgroundColor: isDark ? "#3A3D44" : "#2D2E32" }]}
            onPress={onWithdrawAgain}
          >
            <AppText weight={SEMI_BOLD} style={styles.againText}>Withdrawal Again</AppText>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </AppSafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 52,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  content: { padding: 16, paddingBottom: 40 },
  stepper: { marginTop: 10 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stepTrack: { width: 18, alignItems: 'center' },
  stepDotWrap: { width: 18, height: 14, alignItems: 'center', justifyContent: 'center' },
  stepDotHalo: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  stepDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#D1D5DB' },
  stepLineClip: { width: 2, height: STEP_LINE_HEIGHT, overflow: 'hidden', marginTop: 2 },
  stepLineFill: { width: 2, height: STEP_LINE_HEIGHT },
  note: { lineHeight: 18, marginTop: 10 },
  confirmBtn: { marginTop: 16 },
  linkRow: { paddingVertical: 8 },
  card: { marginTop: 20, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  row: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  rowRight: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10, maxWidth: '66%' },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(148, 163, 184, 0.12)',
  },
  icon: { width: 14, height: 14 },
  iconBtnDisabled: { opacity: 0.35 },
  addrValue: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  unverifiedBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "rgba(245, 158, 11, 0.16)",
  },
  refBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "rgba(148, 163, 184, 0.16)",
  },
  coinRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  coinIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coinImg: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  chatRow: { marginTop: 20, alignItems: 'center' },
  cancelWithdrawBtn: {
    alignSelf: "stretch",
    width: "100%",
    marginTop: 12,
    height: 46,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#C45C5C",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  cancelWithdrawBtnBusy: { opacity: 0.6 },
  cancelWithdrawText: {
    color: "#C45C5C",
    fontSize: 14,
    letterSpacing: 0.14,
  },
  againBtn: {
    alignSelf: "stretch",
    width: "100%",
    marginTop: 16,
    height: 46,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#2D2E32",
  },
  againText: {
    color: "#FFFFFF",
    fontSize: 14,
    letterSpacing: 0.14,
  },
});
