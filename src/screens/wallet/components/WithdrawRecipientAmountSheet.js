import React, { forwardRef } from "react";
import { Platform, View, StyleSheet, TouchableOpacity } from "react-native";
import RBSheet from "react-native-raw-bottom-sheet";
import { AppText, Button, EIGHTEEN, FOURTEEN, MEDIUM, SEMI_BOLD, TWELVE } from "../../../common";
import { useTheme } from "../../../hooks/useTheme";
import { formatWithdrawAmountDisplay } from "../../../helper/walletChainHelpers";

function truncateMid(value) {
  const s = String(value || "").trim();
  if (!s) return "—";
  if (s.length <= 20) return s;
  return `${s.slice(0, 10)}…${s.slice(-8)}`;
}

function money(n, coin) {
  if (n == null || !Number.isFinite(Number(n))) return `— ${coin || ""}`.trim();
  return `${formatWithdrawAmountDisplay(n)} ${coin || ""}`.trim();
}

const WithdrawRecipientAmountSheet = forwardRef(function WithdrawRecipientAmountSheet(
  { snapshot, onDone, onSaveAddress, onClosed },
  ref
) {
  const { colors: themeColors, isDark } = useTheme();
  const snap = snapshot || {};
  const coin = snap.coin || "—";
  const border = isDark ? themeColors.border : "#EEE";

  const Row = ({ label, value, right }) => (
    <View style={[styles.row, { borderBottomColor: border }]}>
      <AppText type={TWELVE} style={{ color: themeColors.secondaryText }}>
        {label}
      </AppText>
      <View style={styles.rowRight}>
        <AppText type={FOURTEEN} weight={MEDIUM} numberOfLines={1} style={{ color: themeColors.text, flexShrink: 1 }}>
          {value}
        </AppText>
        {right}
      </View>
    </View>
  );

  return (
    <RBSheet
      ref={ref}
      closeOnDragDown
      closeOnPressMask={false}
      height={460}
      onClose={onClosed}
      customModalProps={Platform.OS === "android" ? { statusBarTranslucent: true } : undefined}
      customStyles={{
        container: {
          backgroundColor: themeColors.background,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          paddingHorizontal: 20,
          paddingBottom: 20,
        },
        draggableIcon: { backgroundColor: isDark ? themeColors.border : "#DDD" },
      }}
    >
      <AppText type={EIGHTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text, textAlign: "center", marginTop: 8 }}>
        Recipient Amount
      </AppText>
      <AppText type={EIGHTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text, textAlign: "center", marginTop: 12 }}>
        {money(snap.receive, coin)}
      </AppText>
      <AppText type={TWELVE} style={{ color: themeColors.secondaryText, textAlign: "center", marginTop: 8, lineHeight: 18 }}>
        Please note that you will receive an email once it is completed.
      </AppText>

      <View style={[styles.card, { borderColor: border }]}>
        <Row
          label="Address"
          value={truncateMid(snap.address)}
          right={
            <TouchableOpacity onPress={onSaveAddress} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <AppText type={TWELVE} weight={SEMI_BOLD} style={{ color: themeColors.text }}>
                Save
              </AppText>
            </TouchableOpacity>
          }
        />
        <Row label="Network" value={snap.networkLabel || "—"} />
        <Row label="Amount" value={money(snap.amount, coin)} />
        <Row label="Receive" value={money(snap.receive, coin)} />
        <Row label="Fee" value={money(snap.fee, coin)} />
      </View>

      <Button
        containerStyle={{ marginTop: 20 }}
        onPress={() => {
          onDone?.();
          ref?.current?.close?.();
        }}
      >
        Done
      </Button>
    </RBSheet>
  );
});

const styles = StyleSheet.create({
  card: { marginTop: 16, borderWidth: 1, borderRadius: 12, overflow: "hidden" },
  row: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  rowRight: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 10, maxWidth: "68%" },
});

export default WithdrawRecipientAmountSheet;
