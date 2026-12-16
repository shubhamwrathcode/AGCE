import React, { useMemo, useEffect } from "react";
import { View, ScrollView, StyleSheet, TouchableOpacity, Linking, Clipboard } from "react-native";
import { useRoute } from "@react-navigation/native";
import { AppSafeAreaView, AppText, Toolbar, SEMI_BOLD, TWELVE, TEN, FOURTEEN, BOLD, MEDIUM, THIRTEEN, ELEVEN, Button, EIGHTEEN } from "../../shared";
import { colors } from "../../theme/colors";
import { useTheme } from "../../hooks/useTheme";
import FastImage from "react-native-fast-image";
import { back_ic, copyIcon, externalLinkIcon, CREATE_TICKET_ICON } from "../../helper/ImageAssets";
import moment from "moment";
import NavigationService from "../../navigation/NavigationService";
import { CREATE_TICKET_SCREEN, WITHDRAWAL_DECLARATION_SCREEN } from "../../navigation/routes";
import { withdrawNeedsRecipientConfirm } from "../../helper/withdrawalDeclaration";
import { buildWithdrawHistorySteps, formatWithdrawHistoryStatus, isWithdrawAwaitingAdmin } from "../../helper/withdrawHistoryMap";
import { formatWithdrawAmountDisplay, CHAIN_FULL_NAMES, WITHDRAW_NETWORK_LABELS } from "../../helper/walletChainHelpers";
import { showSuccess } from "../../helper/logger";
import { useDispatch } from "react-redux";
import { useAppSelector } from "../../store/hooks";
import { buildCoinImageUri } from "../../helper/coinIconUrl";
import { getWithdrawActiveCoins } from "../../actions/walletActions";

function withdrawStatusTone(label) {
  const t = String(label || "").toLowerCase();
  if (!t || t === "—") return "neutral";
  if (/(completed|confirmed|success|succeed|done)/i.test(t)) return "success";
  if (/(pending|processing|confirming|in progress|queued|await)/i.test(t)) return "pending";
  if (/(rejected|reject|failed|fail|cancel|canceled|error|expired)/i.test(t)) return "danger";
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
  console.log("My Item here",item)

  const dispatch = useDispatch();
  const withdrawActiveCoins = useAppSelector((state) => state.wallet.withdrawActiveCoins);
  const withdrawCoinsList = useMemo(() => (Array.isArray(withdrawActiveCoins) ? withdrawActiveCoins : []), [withdrawActiveCoins]);

  useEffect(() => {
    if (withdrawCoinsList.length === 0) {
      dispatch(getWithdrawActiveCoins());
    }
  }, []);

  const needsRecipientConfirm = Boolean(isAddress) && withdrawNeedsRecipientConfirm(item);
  const awaitingAdmin = isWithdrawAwaitingAdmin(item);
  const statusRaw = item?.status || item?.transaction_status || item?.state || "";
  const status = !isAddress
    ? (item?.status === 1 ? "Completed" : "Pending")
    : formatWithdrawHistoryStatus(statusRaw, { awaitingAdmin });

  const tone = withdrawStatusTone(status);
  const stepperTone = item?.historyOutcomeTone || (tone === "success" || tone === "danger" ? tone : "pending");
  const statusColor = tone === 'success' ? '#16A34A' : tone === 'danger' ? '#DC2626' : tone === 'pending' ? '#B45309' : themeColors.text;
  const stepAccent = stepperTone === 'success' ? '#16A34A' : stepperTone === 'danger' ? '#DC2626' : stepperTone === 'pending' ? '#B45309' : '#64748B';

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
        statusUpper: String(statusRaw || "").toUpperCase().replace(/-/g, "_"),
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
                <View style={styles.stepTrack}>
                  <View style={[styles.stepDot, { backgroundColor: dotColor }]} />
                  {!isLast ? (
                    <View style={[styles.stepLine, { backgroundColor: stepperTone === "success" ? stepAccent : "#C7F9E9" }]} />
                  ) : null}
                </View>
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

        {/* Web detail hides Withdraw Again. */}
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
  stepDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#D1D5DB' },
  stepLine: { width: 2, height: 40, backgroundColor: '#E5E7EB' },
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
});
