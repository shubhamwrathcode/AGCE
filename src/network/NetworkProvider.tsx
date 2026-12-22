import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import NetInfo, { NetInfoState } from "@react-native-community/netinfo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, WifiOff } from "lucide-react-native";
import { AppText, Button, FOURTEEN, MEDIUM, SEMI_BOLD, TWENTY } from "../common";
import { useTheme } from "../hooks/useTheme";
import { socketService } from "../services/socket/SocketService";
import { futureSocketService } from "../services/socket/FutureSocketService";
import { optionsSocketService } from "../services/socket/OptionsSocketService";

/**
 * Reachability probe only. Not the exchange API, so an API outage is not
 * treated as "no internet", and this check never submits an order.
 */
NetInfo.configure({
  reachabilityUrl: "https://clients3.google.com/generate_204",
  reachabilityTest: async (response) => response.status === 204,
  reachabilityShortTimeout: 5 * 1000,
  reachabilityLongTimeout: 30 * 1000,
  reachabilityRequestTimeout: 8 * 1000,
});

const OFFLINE_CONFIRM_MS = 700;
const ONLINE_CONFIRM_MS = 400;
const CONNECTED_BANNER_MS = 2000;

type Reachability = "online" | "offline" | "unknown";

/** true = internet, false = no internet, null = still checking (do not flash the UI). */
export function classifyReachability(state: NetInfoState | null | undefined): boolean | null {
  if (!state) return null;
  if (state.isConnected === false || state.type === "none") return false;
  if (state.isInternetReachable === false) return false;
  if (state.isConnected === true && state.isInternetReachable === true) return true;
  return null;
}

/**
 * If a live socket already exists and dropped, ask it to connect again.
 * Does not create a socket, does not emit orders, deposits, or withdrawals.
 */
function resumeLiveSockets() {
  [socketService, futureSocketService, optionsSocketService].forEach((service) => {
    const socket = service.getSocket?.();
    if (socket && socket.connected !== true) {
      socket.connect();
    }
  });
}

/**
 * Single app-level connectivity overlay. The navigator stays mounted underneath,
 * so the current screen, tab, and form state are kept. No navigation reset.
 */
export function NetworkGate() {
  const { colors: themeColors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const confirmedRef = useRef<Reachability>("unknown");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkingRef = useRef(false);
  const [offline, setOffline] = useState(false);
  const [offlineMounted, setOfflineMounted] = useState(false);
  const [checking, setChecking] = useState(false);
  const [bannerOn, setBannerOn] = useState(false);
  const [bannerMounted, setBannerMounted] = useState(false);
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const contentY = useRef(new Animated.Value(14)).current;
  const iconPulse = useRef(new Animated.Value(0)).current;
  const bannerY = useRef(new Animated.Value(-18)).current;
  const bannerOpacity = useRef(new Animated.Value(0)).current;
  const checkScale = useRef(new Animated.Value(0.7)).current;

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const showConnectedBanner = useCallback(() => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setBannerOn(true);
    bannerTimerRef.current = setTimeout(() => setBannerOn(false), CONNECTED_BANNER_MS);
  }, []);

  const applyReachability = useCallback((online: boolean, immediate = false) => {
    const next: Reachability = online ? "online" : "offline";
    if (next === confirmedRef.current) return;
    clearTimer();
    const wait = immediate ? 0 : next === "offline" ? OFFLINE_CONFIRM_MS : ONLINE_CONFIRM_MS;
    timerRef.current = setTimeout(() => {
      const previous = confirmedRef.current;
      if (next === previous) return;
      confirmedRef.current = next;
      if (next === "offline") {
        setBannerOn(false);
        setOffline(true);
        return;
      }
      setOffline(false);
      if (previous === "offline") {
        resumeLiveSockets();
        showConnectedBanner();
      }
    }, wait);
  }, [showConnectedBanner]);

  const readAndApply = useCallback(async (immediate = false) => {
    const state = await NetInfo.refresh();
    const online = classifyReachability(state);
    if (online == null) return state;
    applyReachability(online, immediate);
    return state;
  }, [applyReachability]);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = NetInfo.addEventListener((state) => {
      if (!mounted) return;
      const online = classifyReachability(state);
      if (online == null) return;
      applyReachability(online);
    });
    NetInfo.fetch().then((state) => {
      if (!mounted) return;
      const online = classifyReachability(state);
      if (online == null) return;
      applyReachability(online);
    });
    return () => {
      mounted = false;
      unsubscribe();
      clearTimer();
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, [applyReachability]);

  useEffect(() => {
    if (!offline) return undefined;
    setOfflineMounted(true);
    overlayOpacity.setValue(0);
    contentY.setValue(14);
    Animated.parallel([
      Animated.timing(overlayOpacity, { toValue: 1, duration: 240, useNativeDriver: true }),
      Animated.timing(contentY, { toValue: 0, duration: 280, useNativeDriver: true }),
    ]).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(iconPulse, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(iconPulse, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [offline, overlayOpacity, contentY, iconPulse]);

  useEffect(() => {
    if (offline || !offlineMounted) return undefined;
    const hide = Animated.timing(overlayOpacity, { toValue: 0, duration: 200, useNativeDriver: true });
    hide.start(({ finished }) => {
      if (finished) setOfflineMounted(false);
    });
    return () => hide.stop();
  }, [offline, offlineMounted, overlayOpacity]);

  useEffect(() => {
    if (!bannerOn) return undefined;
    setBannerMounted(true);
    bannerY.setValue(-18);
    bannerOpacity.setValue(0);
    checkScale.setValue(0.7);
    Animated.parallel([
      Animated.timing(bannerY, { toValue: 0, duration: 240, useNativeDriver: true }),
      Animated.timing(bannerOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.spring(checkScale, { toValue: 1, friction: 6, useNativeDriver: true }),
    ]).start();
    return undefined;
  }, [bannerOn, bannerY, bannerOpacity, checkScale]);

  useEffect(() => {
    if (bannerOn || !bannerMounted) return undefined;
    const hide = Animated.parallel([
      Animated.timing(bannerY, { toValue: -16, duration: 180, useNativeDriver: true }),
      Animated.timing(bannerOpacity, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]);
    hide.start(({ finished }) => {
      if (finished) setBannerMounted(false);
    });
    return () => hide.stop();
  }, [bannerOn, bannerMounted, bannerY, bannerOpacity]);

  const onTryAgain = async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      await readAndApply(true);
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };

  return (
    <>
      {offlineMounted ? (
        <Animated.View
          pointerEvents={offline ? "auto" : "none"}
          style={[
            styles.offline,
            {
              backgroundColor: themeColors.background,
              opacity: overlayOpacity,
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
            },
          ]}
        >
          <Animated.View style={{ alignItems: "center", transform: [{ translateY: contentY }] }}>
            <View style={styles.iconStage}>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.iconHalo,
                  {
                    backgroundColor: isDark ? "rgba(209, 170, 103, 0.28)" : "rgba(48, 50, 55, 0.12)",
                    opacity: iconPulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.7] }),
                    transform: [{ scale: iconPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.16] }) }],
                  },
                ]}
              />
              <View style={[styles.iconWrap, { backgroundColor: isDark ? themeColors.card : "#F3F4F6" }]}>
                <WifiOff size={40} color={isDark ? "#D1AA67" : "#303237"} strokeWidth={1.75} />
              </View>
            </View>
            <AppText type={TWENTY} weight={SEMI_BOLD} style={[styles.title, { color: themeColors.text }]}>
              No Internet Connection
            </AppText>
            <AppText type={FOURTEEN} weight={MEDIUM} style={[styles.description, { color: themeColors.secondaryText }]}>
              Please check your internet connection and try again.
            </AppText>
            <Button
              loading={checking}
              onPress={onTryAgain}
              containerStyle={styles.button}
            >
              Try Again
            </Button>
          </Animated.View>
        </Animated.View>
      ) : null}
      {bannerMounted ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.bannerWrap,
            { top: insets.top + 8, opacity: bannerOpacity, transform: [{ translateY: bannerY }] },
          ]}
        >
          <View style={styles.banner}>
            <Animated.View style={{ transform: [{ scale: checkScale }] }}>
              <Check size={16} color="#FFFFFF" strokeWidth={2.5} />
            </Animated.View>
            <AppText type={FOURTEEN} weight={SEMI_BOLD} style={styles.bannerText}>
              Connected
            </AppText>
          </View>
        </Animated.View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  offline: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 1000,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  iconStage: {
    width: 108,
    height: 108,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  iconHalo: {
    position: "absolute",
    width: 88,
    height: 88,
    borderRadius: 44,
  },
  iconWrap: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    textAlign: "center",
  },
  description: {
    textAlign: "center",
    marginTop: 8,
    lineHeight: 20,
    maxWidth: 280,
  },
  button: {
    marginTop: 28,
    width: 220,
  },
  bannerWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 1001,
    elevation: 1001,
    alignItems: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#16A34A",
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 14,
    gap: 6,
  },
  bannerText: {
    color: "#FFFFFF",
  },
});
