import React, { useCallback, useEffect, useRef } from "react";
import { View, ScrollView, StyleSheet, TouchableOpacity, Linking, Animated } from "react-native";
import { useRoute } from "@react-navigation/native";
import { AppSafeAreaView, AppText, SEMI_BOLD, TWELVE, FOURTEEN, BOLD, MEDIUM, EIGHTEEN } from "../../shared";
import { colors } from "../../theme/colors";
import { useTheme } from "../../hooks/useTheme";
import FastImage from "react-native-fast-image";
import { back_ic, copyIcon, externalLinkIcon } from "../../helper/ImageAssets";
import moment from "moment";
import NavigationService from "../../navigation/NavigationService";
import { CREATE_TICKET_SCREEN, DEPOSIT_DECLARATION_SCREEN } from "../../navigation/routes";
import { copyText } from "../../helper/utility";
import { presentDepositStatus, readDeclarationStatus, readDepositStatus } from "../../helper/depositDeclaration";
import { buildCoinImageUri } from "../../helper/coinIconUrl";

const pickExplorerHref = (raw) => {
  if (raw == null) return null;
  const s = typeof raw === "string" ? raw.trim() : String(raw).trim();
  return s || null;
};

const resolveExplorerUrl = (explorer, kind, value) => {
  const ex = explorer && typeof explorer === "object" ? explorer : {};
  const tpl =
    kind === "address"
      ? pickExplorerHref(ex.address) || pickExplorerHref(ex.address_url) || pickExplorerHref(ex.account)
      : pickExplorerHref(ex.tx) ||
        pickExplorerHref(ex.transaction) ||
        pickExplorerHref(ex.tx_hash_url) ||
        pickExplorerHref(ex.txUrl);
  if (!tpl || !value || value === "—") return null;
  if (/\{address\}/i.test(tpl) && kind === "address") return tpl.replace(/\{address\}/gi, encodeURIComponent(value));
  if ((/\{txid\}/i.test(tpl) || /\{txhash\}/i.test(tpl)) && kind === "tx") {
    return tpl.replace(/\{txid\}/gi, encodeURIComponent(value)).replace(/\{txhash\}/gi, encodeURIComponent(value));
  }
  return tpl;
};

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

const truncateMid = (s) => {
  if (!s || s === "—") return "—";
  const str = String(s);
  if (str.length <= 17) return str;
  return `${str.slice(0, 10)}…${str.slice(-6)}`;
};

export default function DepositHistoryDetail() {
  const route = useRoute();
  const { colors: themeColors, isDark } = useTheme();
  const row = route.params?.row || {};
  const presented = presentDepositStatus(
    readDepositStatus(row) || row.status,
    readDeclarationStatus(row) || row.declarationStatus
  );

  const statusLabel = presented.label || row.statusLabel || "—";
  const tone = presented.tone || row.actionTone || "info";
  const needsSenderConfirm = presented.needsSenderConfirm || row.needsSenderConfirm;
  const rejected = String(row.status || "").trim().toUpperCase().replace(/[^A-Z]/g, "") === "REJECTED" || statusLabel === "Blocked";

  const statusColor =
    tone === "success" ? "#10B981" : tone === "pending" ? "#D97706" : tone === "danger" ? "#EF4444" : themeColors.text;
  const lastDotColor = tone === "success" ? "#00C087" : tone === "danger" ? "#DC2626" : tone === "pending" ? "#B45309" : "#D1D5DB";
  const blinkLast = tone === "pending" || tone === "success" || tone === "danger";
  const coinIconUrl = buildCoinImageUri(row) || buildCoinImageUri(row.currency_id);

  const dateStr = moment(row.createdAt).isValid() ? moment(row.createdAt).format("DD/MM/YYYY, HH:mm:ss") : "—";
  const networkText = row.chain_full_name && row.chain_full_name !== "—" ? row.chain_full_name : row.chain || "—";
  const amountText = `${row.amount ?? "—"} ${row.short_name ?? ""}`.trim();
  const address = row.address && row.address !== "—" ? row.address : "";
  const txid = row.txid && row.txid !== "—" ? row.txid : "";
  const addressUrl = resolveExplorerUrl(row.explorer, "address", address);
  const txUrl = resolveExplorerUrl(row.explorer, "tx", txid);

  const openUrl = useCallback(async (url) => {
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      /* ignore */
    }
  }, []);

  const note = needsSenderConfirm
    ? "Balance has not increased."
    : tone === "danger"
      ? rejected
        ? "Blocked by screening. Our team will review the transaction shortly and you will get an update via email."
        : "This deposit did not complete as expected. If funds left your external wallet, contact support with this reference."
      : tone === "success"
        ? "Your deposit has been credited. Balances may take a moment to update everywhere."
        : "Please note that you will receive an email once this deposit is confirmed.";

  const firstStepTitle = tone === "danger" ? "Deposit recorded" : tone === "success" ? "Deposit received" : "Deposit submitted";
  const secondStepTitle = tone === "danger" ? (statusLabel !== "—" ? statusLabel : "Deposit unsuccessful") : statusLabel !== "—" ? statusLabel : tone === "success" ? "Credited" : "Processing";

  const Row = ({ label, value, right }) => (
    <View style={[styles.row, { borderBottomColor: isDark ? themeColors.border : "#EEE" }]}>
      <AppText type={FOURTEEN} weight={MEDIUM} style={{ color: isDark ? "#8E8E93" : "#666666" }}>
        {label}
      </AppText>
      <View style={styles.rowRight}>
        {typeof value === "string" ? (
          <AppText
            type={FOURTEEN}
            weight={MEDIUM}
            numberOfLines={1}
            ellipsizeMode="middle"
            style={{ color: themeColors.text, flexShrink: 1 }}
          >
            {value}
          </AppText>
        ) : (
          value
        )}
        {right ? <View style={styles.rowActions}>{right}</View> : null}
      </View>
    </View>
  );

  const IconActions = ({ value, url }) =>
    value ? (
      <>
        <TouchableOpacity onPress={() => copyText(value)} style={styles.iconBtn}>
          <FastImage source={copyIcon} style={styles.icon} resizeMode="contain" tintColor={themeColors.secondaryText} />
        </TouchableOpacity>
        {url ? (
          <TouchableOpacity onPress={() => openUrl(url)} style={styles.iconBtn}>
            <FastImage source={externalLinkIcon} style={styles.icon} resizeMode="contain" tintColor={themeColors.secondaryText} />
          </TouchableOpacity>
        ) : null}
      </>
    ) : null;

  return (
    <AppSafeAreaView style={{ flex: 1, backgroundColor: themeColors.background }}>
      <View style={[styles.header, { borderBottomColor: isDark ? themeColors.border : "#EEE" }]}>
        <TouchableOpacity onPress={() => NavigationService.goBack()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <FastImage source={back_ic} style={{ width: 18, height: 18 }} resizeMode="contain" tintColor={themeColors.text} />
        </TouchableOpacity>
        <AppText type={EIGHTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>
          Deposit Details
        </AppText>
        <View style={{ width: 18, height: 18 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.stepper}>
          <View style={styles.stepRow}>
            <StatusStepTrack
              isLast={false}
              dotColor="#00C087"
              lineColor={statusLineColor(tone)}
              blink={false}
            />
            <View style={{ flex: 1 }}>
              <AppText type={FOURTEEN} weight={MEDIUM} style={{ color: themeColors.text }}>
                {firstStepTitle}
              </AppText>
              <AppText type={TWELVE} weight={MEDIUM} style={{ color: themeColors.secondaryText, marginTop: 4 }}>
                {dateStr}
              </AppText>
            </View>
          </View>

          <View style={styles.stepRow}>
            <StatusStepTrack
              isLast
              dotColor={lastDotColor}
              lineColor={statusLineColor(tone)}
              blink={blinkLast}
            />
            <View style={{ flex: 1 }}>
              <AppText type={FOURTEEN} weight={BOLD} style={{ color: themeColors.text }}>
                {secondStepTitle}
              </AppText>
              {tone !== "success" && tone !== "danger" ? (
                <AppText type={TWELVE} weight={MEDIUM} style={{ color: themeColors.secondaryText, marginTop: 4 }}>
                  You will receive an email when this deposit completes.
                </AppText>
              ) : null}
              <AppText type={TWELVE} weight={MEDIUM} style={{ color: themeColors.secondaryText, marginTop: 4 }}>
                {dateStr}
              </AppText>
            </View>
          </View>
        </View>

        <AppText type={TWELVE} weight={MEDIUM} style={[styles.note, { color: tone === "danger" ? "#FF3F34" : themeColors.secondaryText }]}>
          {note}
        </AppText>

        <TouchableOpacity onPress={() => NavigationService.navigate(CREATE_TICKET_SCREEN)} style={styles.reportRow}>
          <AppText type={TWELVE} weight={MEDIUM} style={{ color: colors.orangeTheme }}>
            Report Scam
          </AppText>
        </TouchableOpacity>

        <View style={[styles.card, { borderColor: isDark ? themeColors.border : "#EEE" }]}>
          <View style={[styles.row, styles.statusRow, { borderBottomColor: isDark ? themeColors.border : "#EEE" }]}>
            <AppText type={FOURTEEN} weight={MEDIUM} style={{ color: isDark ? "#8E8E93" : "#666666" }}>
              Status
            </AppText>
            <View style={styles.statusStack}>
              <AppText type={FOURTEEN} weight={BOLD} style={{ color: statusColor }}>
                {statusLabel}
              </AppText>
              {needsSenderConfirm ? (
                <TouchableOpacity
                  onPress={() => NavigationService.navigate(DEPOSIT_DECLARATION_SCREEN, { depositId: row.id, row })}
                  style={styles.confirmBtn}
                >
                  <AppText type={TWELVE} weight={BOLD} style={{ color: "#000000" }}>
                    Confirm sender
                  </AppText>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
          <Row label="Date" value={dateStr} />
          <Row label="Deposit wallet" value={row.depositWallet || "Main Wallet"} />
          <Row
            label="Coin"
            value={
              <View style={styles.coinValue}>
                {coinIconUrl ? (
                  <FastImage source={{ uri: coinIconUrl }} style={styles.coinIcon} resizeMode="contain" />
                ) : null}
                <AppText type={FOURTEEN} weight={MEDIUM} style={{ color: themeColors.text }}>
                  {row.short_name || "—"}
                </AppText>
              </View>
            }
          />
          <Row label="Amount" value={amountText} />
          <Row label="Network" value={networkText} />
          <Row label="Address" value={truncateMid(address || "—")} right={<IconActions value={address} url={addressUrl} />} />
          <Row label="TxID" value={truncateMid(txid || "—")} right={<IconActions value={txid} url={txUrl} />} />
        </View>

        <TouchableOpacity onPress={() => NavigationService.navigate(CREATE_TICKET_SCREEN)} style={styles.chatRow}>
          <AppText type={TWELVE} style={{ color: colors.orangeTheme }}>
            Need help? Chat with us
          </AppText>
        </TouchableOpacity>
      </ScrollView>
    </AppSafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 52,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
  },
  content: { padding: 16, paddingBottom: 40 },
  stepper: { marginTop: 10 },
  stepRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  stepTrack: { width: 18, alignItems: "center" },
  stepDotWrap: { width: 18, height: 14, alignItems: "center", justifyContent: "center" },
  stepDotHalo: { position: "absolute", width: 10, height: 10, borderRadius: 5 },
  stepDot: { width: 10, height: 10, borderRadius: 5 },
  stepLineClip: { width: 2, height: STEP_LINE_HEIGHT, overflow: "hidden", marginTop: 2 },
  stepLineFill: { width: 2, height: STEP_LINE_HEIGHT },
  note: { lineHeight: 18, marginTop: 10 },
  reportRow: { marginTop: 12, alignSelf: "flex-start" },
  statusRow: { alignItems: "flex-start" },
  statusStack: { alignItems: "flex-end", gap: 8, maxWidth: "66%" },
  confirmBtn: {
    backgroundColor: "#D1AA67",
    borderRadius: 999,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  coinValue: { flexDirection: "row", alignItems: "center", gap: 8 },
  coinIcon: { width: 22, height: 22, borderRadius: 11 },
  card: { marginTop: 20, borderWidth: 1, borderRadius: 12, overflow: "hidden" },
  row: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
  },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 10,
    maxWidth: "66%",
  },
  rowActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(148, 163, 184, 0.12)",
  },
  icon: { width: 14, height: 14 },
  chatRow: { marginTop: 20, alignItems: "center" },
});
