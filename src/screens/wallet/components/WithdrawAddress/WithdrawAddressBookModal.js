import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Dimensions,
  RefreshControl,
  Animated,
} from 'react-native';
import FastImage from 'react-native-fast-image';
import { AppSafeAreaView, AppText, BOLD, FOURTEEN, MEDIUM, SEMI_BOLD, SIXTEEN, TEN, TWELVE } from '../../../../common';
import { back_ic, editIcon } from '../../../../helper/ImageAssets';
import { useTheme } from '../../../../hooks/useTheme';
import { colors } from '../../../../theme/colors';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function WithdrawAddressBookModal({
  visible,
  onClose,
  selectedCurrency,
  addressBookList = [],
  withdrawalAddressHistory = [],
  onSelect,
  onDelete,
  onRefresh,
  onAddAddress,
  refreshing,
  isPendingSatoshiDeposit,
  isPendingMetaMaskSign,
  onResumeSatoshi,
  onResumeMetaMask,
  isDark
}) {
  const { colors: themeColors } = useTheme();
  const [activeTab, setActiveTab] = useState('recent'); // 'recent' or 'saved'
  const slideAnim = useRef(new Animated.Value(SCREEN_WIDTH)).current;
  const [shouldRender, setShouldRender] = useState(visible);

  useEffect(() => {
    if (visible) {
      setShouldRender(true);
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(slideAnim, {
        toValue: SCREEN_WIDTH,
        duration: 250,
        useNativeDriver: true,
      }).start(() => {
        setShouldRender(false);
      });
    }
  }, [visible]);

  const coinSymbol = useMemo(() => {
    return String(
      selectedCurrency?.short_name || selectedCurrency?.symbol || ""
    ).trim().toUpperCase() || "—";
  }, [selectedCurrency]);

  const shortenAddress = (value) => {
    const str = String(value || "").trim();
    if (!str) return "—";
    if (str.length <= 15) return str;
    return `${str.slice(0, 8)}…${str.slice(-6)}`;
  };

  const formatLastUsed = (value) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString("en-GB", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const statusTone = (label) => {
    const text = String(label || "").toLowerCase();
    if (!text) return "neutral";
    if (/(completed|confirmed|success|succeed|done)/i.test(text)) return "success";
    if (/(pending|processing|confirming|queued|await|submitted|review|approval)/i.test(text)) return "pending";
    if (/(rejected|reject|failed|fail|cancel|canceled|error|expired)/i.test(text)) return "danger";
    return "info";
  };

  const renderAddressCard = (item, isHistory = false) => {
    const addr = String(item.address || "").trim();
    const label = isHistory ? (item.coin || coinSymbol) : (item.label || "Saved");
    const network = String(item.chain || item.network || "").toUpperCase();
    const statusRaw = String(item.last_status || item.status || "").toUpperCase();
    const tone = statusTone(statusRaw);
    const statusLabel = statusRaw.replace(/_/g, " ");
    const usedCount = Number(item.times_used);
    const lastUsed = formatLastUsed(item.last_used || item.last_used_at);
    const statusColor = tone === "info" ? "#16A34A"
      : tone === "pending" ? "#B45309"
        : tone === "danger" ? "#B91C1C"
          : "#475569";

    return (
      <TouchableOpacity
        key={`${addr}-${network}-${label}-${isHistory}`}
        activeOpacity={0.7}
        onPress={() => {
          onSelect(item);
          onClose();
        }}
        style={[
          styles.card,
          { borderColor: isDark ? "rgba(148, 163, 184, 0.35)" : "#E5E7EB" }
        ]}
      >
        <View style={styles.cardTop}>
          <AppText weight={SEMI_BOLD} type={FOURTEEN} style={{ color: isDark ? "#FFFFFF" : "#1E2329", flex: 1 }} numberOfLines={1}>
            {label}
          </AppText>
          {!!network && (
            <AppText weight={SEMI_BOLD} style={{ color: "#84888C", fontSize: 11, marginRight: 8 }}>
              {network}
            </AppText>
          )}
          {!!statusRaw && (
            <View style={styles.statusBadge}>
              <AppText weight={SEMI_BOLD} style={{ color: statusColor, fontSize: 11, letterSpacing: 0.2 }}>
                {statusLabel}
              </AppText>
            </View>
          )}
          {!isHistory && (
            <TouchableOpacity
              onPress={() => onDelete && onDelete(item)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.removeBtn}
            >
              <AppText style={{ color: "#94A3B8", fontSize: 20, lineHeight: 20 }}>×</AppText>
            </TouchableOpacity>
          )}
        </View>

        <AppText type={TWELVE} weight={MEDIUM} style={[styles.addressText, { color: isDark ? "#DBDBDB" : "#303236" }]}>
          {shortenAddress(addr)}
        </AppText>

        {isHistory && (Number.isFinite(usedCount) && usedCount > 0 || !!lastUsed) ? (
          <AppText style={styles.historyMeta}>
            {Number.isFinite(usedCount) && usedCount > 0 ? `Used ${usedCount}×` : ""}
            {Number.isFinite(usedCount) && usedCount > 0 && lastUsed ? " · " : ""}
            {lastUsed ? `Last: ${lastUsed}` : ""}
          </AppText>
        ) : null}

        {isPendingSatoshiDeposit && isPendingSatoshiDeposit(item) && (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation && e.stopPropagation();
              onResumeSatoshi && onResumeSatoshi(item);
            }}
            style={[styles.resumeBtn, { backgroundColor: isDark ? "#1E222D" : "#F9FAFB", borderColor: isDark ? "#2A2E39" : "#E5E7EB" }]}
          >
            <AppText type={TEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>Show deposit QR & amount</AppText>
          </TouchableOpacity>
        )}

        {isPendingMetaMaskSign && isPendingMetaMaskSign(item) && (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation && e.stopPropagation();
              onResumeMetaMask && onResumeMetaMask(item);
            }}
            style={[styles.resumeBtn, { backgroundColor: isDark ? "#1E222D" : "#F9FAFB", borderColor: isDark ? "#2A2E39" : "#E5E7EB" }]}
          >
            <AppText type={TEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>Sign with MetaMask to complete</AppText>
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  };

  if (!shouldRender) return null;

  return (
    <Animated.View
      style={[
        styles.container,
        {
          backgroundColor: themeColors.background,
          transform: [{ translateX: slideAnim }]
        }
      ]}
    >
      <AppSafeAreaView style={{ flex: 1 }}>
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: isDark ? "#2A2E39" : "#E5E7EB" }]}>
          <TouchableOpacity onPress={onClose} style={{ width: 40 }}>
            <FastImage source={back_ic} resizeMode='contain' style={{ width: 20, height: 20 }} tintColor={isDark ? colors.white : colors.black} />
          </TouchableOpacity>

          <View style={styles.headerCenter}>
            <AppText weight={BOLD} type={SIXTEEN} style={{ color: themeColors.text, marginLeft: 8 }}>
              Address Book
            </AppText>
          </View>

          <View style={{ width: 40 }} />
        </View>

        <View style={styles.tabsContainer}>
          {[
            { key: 'recent', label: 'Recent' },
            { key: 'saved', label: 'My Address' },
          ].map((tab) => {
            const selected = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveTab(tab.key)}
                style={[
                  styles.tab,
                  selected && {
                    backgroundColor: isDark ? "rgba(243, 244, 246, 0.18)" : "#F3F4F6",
                  },
                ]}
              >
                <AppText style={{ color: selected ? (isDark ? "#FFFFFF" : "#070808") : "#84888C", fontSize: 12 }}>
                  {tab.label}
                </AppText>
              </TouchableOpacity>
            );
          })}
          {activeTab === "saved" ? (
            <TouchableOpacity onPress={onAddAddress} style={styles.editBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <FastImage source={editIcon} style={{ width: 16, height: 16 }} tintColor="#84888C" resizeMode="contain" />
            </TouchableOpacity>
          ) : null}
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={themeColors.text}
            />
          }
        >
          {activeTab === 'saved' ? (
            addressBookList.length > 0 ? (
              addressBookList.map(item => renderAddressCard(item, false))
            ) : (
              <View style={styles.emptyContainer}>
                <AppText style={{ color: isDark ? "#A5A7AA" : "#5D6470", textAlign: "center" }}>
                  {refreshing ? "Loading addresses…" : "No saved addresses. Save one from the form below."}
                </AppText>
              </View>
            )
          ) : (
            <>
              <AppText style={styles.historyHint}>
                Your recently used withdrawal addresses. Select an address to use it again.
              </AppText>
              <TouchableOpacity onPress={onAddAddress} style={{ alignSelf: "flex-start", marginBottom: 12 }}>
                <AppText style={styles.saveLink}>Save address</AppText>
              </TouchableOpacity>
              {withdrawalAddressHistory.length > 0 ? (
                withdrawalAddressHistory.map(item => renderAddressCard(item, true))
              ) : (
                <View style={styles.emptyContainer}>
                  <AppText style={{ color: isDark ? "#A5A7AA" : "#5D6470", textAlign: "center" }}>
                    {refreshing ? "Loading recent addresses…" : "No recent withdrawal addresses yet."}
                  </AppText>
                </View>
              )}
            </>
          )}
        </ScrollView>
      </AppSafeAreaView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 10,
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  coinIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  tabsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
    gap: 10,
  },
  tab: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  editBtn: {
    marginLeft: 'auto',
    padding: 6,
  },
  historyHint: {
    color: '#A5A7AA',
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 10,
  },
  saveLink: {
    color: '#B98835',
    fontSize: 16,
    textDecorationLine: 'underline',
    textDecorationColor: '#B98835',
  },
  card: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(248, 250, 252, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.45)',
  },
  removeBtn: {
    marginLeft: 8,
    paddingHorizontal: 2,
  },
  addressText: {
    marginTop: 6,
    lineHeight: 18,
  },
  historyMeta: {
    marginTop: 6,
    fontSize: 11,
    lineHeight: 15,
    color: '#64748B',
  },
  emptyContainer: {
    paddingTop: 40,
    alignItems: 'center',
  },
  resumeBtn: {
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: "flex-start",
  }
});
