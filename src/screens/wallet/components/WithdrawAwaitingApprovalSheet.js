import React, { forwardRef } from "react";
import { Platform, View, StyleSheet } from "react-native";
import RBSheet from "react-native-raw-bottom-sheet";
import { AppText, Button, EIGHTEEN, FOURTEEN, SEMI_BOLD } from "../../../common";
import { useTheme } from "../../../hooks/useTheme";

const WithdrawAwaitingApprovalSheet = forwardRef(function WithdrawAwaitingApprovalSheet({ onOk, onClosed }, ref) {
  const { colors: themeColors, isDark } = useTheme();

  return (
    <RBSheet
      ref={ref}
      closeOnDragDown
      closeOnPressMask
      height={340}
      onClose={onClosed}
      customModalProps={Platform.OS === "android" ? { statusBarTranslucent: true } : undefined}
      customStyles={{
        container: {
          backgroundColor: themeColors.background,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          paddingHorizontal: 20,
          paddingBottom: 24,
        },
        draggableIcon: { backgroundColor: isDark ? themeColors.border : "#DDD" },
      }}
    >
      <View style={styles.body}>
        <AppText type={EIGHTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text, textAlign: "center" }}>
          Awaiting Approval
        </AppText>
        <AppText type={FOURTEEN} style={[styles.text, { color: themeColors.secondaryText }]}>
          Your withdrawal request is currently under review and may take up to 12 hours. You can check the status anytime in your withdrawal history.
        </AppText>
        <Button
          containerStyle={styles.ok}
          onPress={() => onOk?.()}
        >
          OK
        </Button>
      </View>
    </RBSheet>
  );
});

const styles = StyleSheet.create({
  body: { paddingTop: 12 },
  text: { lineHeight: 22, textAlign: "center", marginTop: 16 },
  ok: { marginTop: 28 },
});

export default WithdrawAwaitingApprovalSheet;
