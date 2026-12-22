import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  FlatList,
  ActivityIndicator,
  Keyboard,
  Platform,
  Dimensions,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-aware-scroll-view";
import { StackActions, useNavigation, useRoute } from "@react-navigation/native";
import { AppSafeAreaView, AppText, Button, SEMI_BOLD, TWELVE, FOURTEEN, BOLD, MEDIUM, EIGHTEEN, SIXTEEN } from "../../shared";
import { colors } from "../../theme/colors";
import { useTheme } from "../../hooks/useTheme";
import FastImage from "react-native-fast-image";
import { back_ic, checkIc, downIcon, searchIcon } from "../../helper/ImageAssets";
import NavigationService from "../../navigation/NavigationService";
import { appOperation } from "../../appOperation";
import { useAppDispatch } from "../../store/hooks";
import { verifyWithdraw } from "../../actions/walletActions";
import { alertSuccessMessage } from "../../helper/logger";
import { declarationChoiceValue, optionLabel, stepReady } from "../../helper/depositDeclaration";
import {
  buildWithdrawalDeclarationBody,
  classifyWithdrawalDetail,
  classifyWithdrawalSubmit,
  localWithdrawalDeclarationError,
  withWithdrawalFormOptions,
} from "../../helper/withdrawalDeclaration";

const EMPTY_FORM = {
  senderIsSelf: null,
  sourceType: "",
  senderType: "",
  firstName: "",
  lastName: "",
  companyName: "",
  country: "",
  exchangeName: "",
  confirmed: false,
};

const LAST_STEP = 2;

function textOrDash(value) {
  if (value == null || value === "") return "—";
  return String(value);
}

async function readApi(request) {
  try {
    const res = await request();
    return res && typeof res === "object" ? res : { success: false };
  } catch (err) {
    if (err && typeof err === "object") return err;
    return { success: false, message: err ? String(err) : "" };
  }
}

function flagEmoji(code) {
  const iso = String(code || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) return "";
  return iso.replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)));
}

function countryOptionsFromIntl() {
  const display = typeof Intl !== "undefined" && Intl.DisplayNames ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
  if (!display) return [];
  const opts = [];
  for (let i = 65; i <= 90; i += 1) {
    for (let j = 65; j <= 90; j += 1) {
      const code = String.fromCharCode(i) + String.fromCharCode(j);
      let name = "";
      try {
        name = display.of(code) || "";
      } catch {
        name = "";
      }
      if (!name || name.toUpperCase() === code) continue;
      if (opts.some((opt) => opt.label === name)) continue;
      opts.push({ value: code, label: name, flag: flagEmoji(code) });
    }
  }
  opts.sort((a, b) => a.label.localeCompare(b.label));
  return opts;
}

function countryOptionsFromApi(res) {
  const raw = res?.success ? res?.data : res;
  const list = Array.isArray(raw) ? raw : raw?.countries;
  if (!Array.isArray(list)) return [];
  return list
    .map((c) => {
      const code = String(c?.code || c?.iso2 || c?.alpha2 || "").trim();
      const name = String(c?.name || c?.country_name || c?.label || "").trim();
      if (!name) return null;
      const value = /^[A-Za-z]{2}$/.test(code) ? code.toUpperCase() : name;
      const flag = typeof c?.flag === "string" && c.flag.trim() ? c.flag.trim() : flagEmoji(value);
      return { value, label: name, flag };
    })
    .filter(Boolean)
    .sort((a, b) => a.label.localeCompare(b.label));
}

function CountryFlag({ flag }) {
  if (!flag) return <View style={styles.flagSpacer} />;
  if (/^https?:\/\//i.test(flag)) {
    return <FastImage source={{ uri: flag }} style={styles.flagImage} resizeMode="cover" />;
  }
  return <AppText style={styles.flagEmoji}>{flag}</AppText>;
}

function ChoiceRow({ checked, label, onPress, border, fieldBg, textColor, secondary }) {
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      style={[styles.choice, { borderColor: checked ? colors.orangeTheme : border, backgroundColor: fieldBg }]}
    >
      <View style={[styles.radio, { borderColor: checked ? colors.orangeTheme : secondary }]}>
        {checked ? <View style={[styles.radioDot, { backgroundColor: colors.orangeTheme }]} /> : null}
      </View>
      <AppText type={FOURTEEN} weight={MEDIUM} style={{ color: textColor, flex: 1 }}>
        {label}
      </AppText>
    </TouchableOpacity>
  );
}

function TextField({ label, value, onChangeText, textColor, secondary, border, fieldBg }) {
  return (
    <View style={styles.field}>
      <AppText type={TWELVE} weight={MEDIUM} style={{ color: secondary, marginBottom: 6 }}>
        {label}
      </AppText>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder="Enter here"
        placeholderTextColor={secondary}
        style={[styles.input, { color: textColor, borderColor: border, backgroundColor: fieldBg }]}
      />
    </View>
  );
}

export default function WithdrawalDeclaration() {
  const navigation = useNavigation();
  const route = useRoute();
  const dispatch = useAppDispatch();
  const { colors: themeColors, isDark } = useTheme();
  const withdrawalId = String(
    route.params?.withdrawalId || route.params?.row?.id || route.params?.row?._id || ""
  ).trim();

  const [phase, setPhase] = useState("loading");
  const [payload, setPayload] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [formState, setFormState] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [retryCredit, setRetryCredit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState(0);
  const [countries, setCountries] = useState([]);
  const [countryOpen, setCountryOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState("");
  const [keyboardPad, setKeyboardPad] = useState(0);

  const leaveToHistory = useCallback(() => {
    navigation.dispatch(StackActions.pop(2));
  }, [navigation]);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardPad(event?.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardPad(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const load = useCallback(async () => {
    if (!withdrawalId) {
      leaveToHistory();
      return;
    }
    setPhase("loading");
    setLoadError("");
    const res = await readApi(() => appOperation.customer.get_withdrawal_declaration(withdrawalId));
    const classified = classifyWithdrawalDetail(res);
    if (classified.kind === "leave") {
      leaveToHistory();
      return;
    }
    if (classified.kind !== "ok") {
      setPhase("error");
      setLoadError(classified.message);
      return;
    }
    const card = classified.data.withdrawal;
    const status = String(card?.status || "").toUpperCase();
    setPayload(classified.data);
    if (status === "COMPLETED") {
      setPhase("summary");
      return;
    }
    if (status === "AWAITING_DECLARATION") {
      setPhase("form");
      return;
    }
    setPhase("other");
  }, [withdrawalId, leaveToHistory]);

  useEffect(() => {
    setFormState(EMPTY_FORM);
    setFormError("");
    setRetryCredit(false);
    setStep(0);
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await readApi(() => appOperation.customer.get_countries());
      const fromApi = countryOptionsFromApi(res);
      const next = fromApi.length ? fromApi : countryOptionsFromIntl();
      if (!cancelled) setCountries(next);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const passedRow = route.params?.row || {};
  const deposit = payload?.withdrawal || null;
  const form = useMemo(() => withWithdrawalFormOptions(payload?.form), [payload]);
  const prefill = payload?.prefill || {};
  const showPersonalName = formState.senderIsSelf === true || formState.senderType === "PERSONAL";
  const showCompany = formState.senderIsSelf === false && formState.senderType === "COMPANY";
  const showSenderType = formState.senderIsSelf === false;
  const showExchange = formState.sourceType === "EXCHANGE";
  const canAdvance = stepReady(step, formState);
  const countryLabel = optionLabel(countries, formState.country);
  const selectedCountry = countries.find((c) => c.value === formState.country) || null;
  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter((c) => c.label.toLowerCase().includes(q) || String(c.value).toLowerCase().includes(q));
  }, [countries, countryQuery]);

  const border = isDark ? themeColors.border : "#EEE";
  const fieldBg = isDark ? "rgba(255,255,255,0.04)" : "#FAFAFA";

  const chooseSender = (value) => {
    const next = declarationChoiceValue(value);
    setFormError("");
    setRetryCredit(false);
    setFormState((prev) => {
      if (next === true) {
        return {
          ...prev,
          senderIsSelf: true,
          senderType: "",
          firstName: prefill.first_name || prefill.firstName || "",
          lastName: prefill.last_name || prefill.lastName || "",
          companyName: "",
        };
      }
      return {
        ...prev,
        senderIsSelf: false,
        senderType: "",
        firstName: "",
        lastName: "",
        companyName: "",
      };
    });
  };

  const finishSuccess = async (message) => {
    try {
      await dispatch(verifyWithdraw({}));
    } catch {
      /* Wallet screens refetch on their own focus. */
    }
    if (message) alertSuccessMessage(message);
    leaveToHistory();
  };

  const onSubmit = async () => {
    if (submitting || step < LAST_STEP) return;
    const message = localWithdrawalDeclarationError(formState);
    if (message) {
      setRetryCredit(false);
      setFormError(message);
      return;
    }
    setSubmitting(true);
    setFormError("");
    setRetryCredit(false);
    try {
      const body = buildWithdrawalDeclarationBody(formState);
      const res = await readApi(() => appOperation.customer.submit_withdrawal_declaration(withdrawalId, body));
      const classified = classifyWithdrawalSubmit(res);
      if (classified.kind === "ok") {
        await finishSuccess(classified.message);
        return;
      }
      if (classified.kind === "leave") {
        leaveToHistory();
        return;
      }
      if (classified.kind === "invalid") {
        setFormError(classified.message || "Check the details and try again");
        return;
      }
      setRetryCredit(true);
    } catch {
      setRetryCredit(true);
    } finally {
      setSubmitting(false);
    }
  };

  const summaryRows = useMemo(() => {
    const declaration = deposit?.declaration || {};
    const senderIsSelf = declaration.sender_is_self ?? declaration.recipient_is_self;
    const senderType = declaration.sender_type || declaration.recipient_type;
    const personal = senderType !== "COMPANY";
    const name = personal
      ? [declaration.first_name, declaration.last_name].filter(Boolean).join(" ")
      : declaration.company_name;
    const senderLabel = optionLabel(form.sender_is_self, senderIsSelf);
    const typeLabel = optionLabel(form.sender_type, senderType);
    const sourceLabel = optionLabel(form.source_type, declaration.source_type);
    return [
      ["Who will receive this withdrawal?", senderLabel],
      senderIsSelf === false ? ["Recipient type", typeLabel] : null,
      name ? ["Name", name] : null,
      declaration.country ? ["Country of residence", optionLabel(countries, declaration.country) || declaration.country] : null,
      ["Address type", sourceLabel],
      declaration.exchange_name ? ["Exchange name", declaration.exchange_name] : null,
    ].filter((row) => row && row[1]);
  }, [countries, deposit, form]);

  return (
    <AppSafeAreaView style={{ flex: 1, backgroundColor: themeColors.background }}>
      <View style={[styles.header, { borderBottomColor: border }]}>
        <TouchableOpacity onPress={() => NavigationService.goBack()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <FastImage source={back_ic} style={{ width: 18, height: 18 }} resizeMode="contain" tintColor={themeColors.text} />
        </TouchableOpacity>
        <AppText type={EIGHTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>
          Address Confirmation
        </AppText>
        <View style={{ width: 18, height: 18 }} />
      </View>

      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        enableOnAndroid
        enableAutomaticScroll
        enableResetScrollToCoords={false}
        extraScrollHeight={Platform.OS === "ios" ? 28 : 96}
        extraHeight={Platform.OS === "ios" ? 28 : 96}
        keyboardOpeningTime={0}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: 40 + keyboardPad }]}
      >
          {phase === "loading" ? (
            <ActivityIndicator style={{ marginTop: 24 }} color={colors.orangeTheme} />
          ) : null}

          {phase === "error" ? (
            <View>
              <AppText type={FOURTEEN} style={{ color: "#FF3F34", marginBottom: 16 }}>
                {loadError}
              </AppText>
              <View style={styles.actions}>
                <TouchableOpacity style={[styles.cancelBtn, { borderColor: border }]} onPress={leaveToHistory}>
                  <AppText type={FOURTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>
                    Cancel
                  </AppText>
                </TouchableOpacity>
                <Button containerStyle={styles.nextBtn} onPress={() => void load()}>
                  Try again
                </Button>
              </View>
            </View>
          ) : null}

          {deposit && phase !== "loading" && phase !== "error" ? (
            <View style={[styles.facts, { borderColor: border }]}>
              <AppText type={SIXTEEN} weight={BOLD} style={{ color: themeColors.text }}>
                {textOrDash(deposit.amount ?? passedRow.amount)} {textOrDash(deposit.short_name || passedRow.short_name || passedRow.currency || passedRow.coin)}
              </AppText>
              <AppText type={TWELVE} style={{ color: themeColors.secondaryText, marginTop: 4 }}>
                Network {textOrDash(deposit.chain || deposit.network || deposit.chain_full_name || passedRow.chain || passedRow.network)}
              </AppText>
              <AppText type={TWELVE} style={{ color: themeColors.secondaryText, marginTop: 4 }}>
                To {textOrDash(deposit.to_address || deposit.address || deposit.from_address || passedRow.addressFull || passedRow.address)}
              </AppText>
            </View>
          ) : null}

          {phase === "summary" ? (
            <View>
              {summaryRows.map(([label, value]) => (
                <View key={label} style={[styles.summaryRow, { borderBottomColor: border }]}>
                  <AppText type={TWELVE} style={{ color: themeColors.secondaryText, flex: 1 }}>
                    {label}
                  </AppText>
                  <AppText type={TWELVE} weight={SEMI_BOLD} style={{ color: themeColors.text, flex: 1, textAlign: "right" }}>
                    {value}
                  </AppText>
                </View>
              ))}
              {deposit?.declaration?.confirmed === true ? (
                <AppText type={TWELVE} style={{ color: themeColors.secondaryText, marginTop: 12 }}>
                  I confirm this information is true and complete.
                </AppText>
              ) : null}
              <Button containerStyle={[styles.nextBtn, { marginTop: 20 }]} onPress={leaveToHistory}>
                Close
              </Button>
            </View>
          ) : null}

          {phase === "other" ? (
            <View>
              <AppText type={FOURTEEN} weight={MEDIUM} style={{ color: themeColors.text }}>
                {deposit?.status === "REJECTED" ? "Rejected" : deposit?.status === "PENDING" ? "Pending" : textOrDash(deposit?.status)}
              </AppText>
              <Button containerStyle={[styles.nextBtn, { marginTop: 20 }]} onPress={leaveToHistory}>
                Close
              </Button>
            </View>
          ) : null}

          {phase === "form" ? (
            <View>
              {step === 0 ? (
                <View>
                  <AppText type={FOURTEEN} style={{ color: themeColors.secondaryText, lineHeight: 20 }}>
                    Please provide the details of the address owner (the person you are transacting with). These details will be used to comply with regulatory requirements when transacting with this address.
                  </AppText>
                  <AppText type={TWELVE} weight={SEMI_BOLD} style={{ color: themeColors.text, marginTop: 12 }}>
                    Your withdrawal stays on hold until you submit.
                  </AppText>
                  <AppText type={SIXTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text, marginTop: 18, marginBottom: 10 }}>
                    Who will receive this withdrawal?
                  </AppText>
                  {form.sender_is_self.map((opt) => (
                    <ChoiceRow
                      key={String(opt.value)}
                      checked={formState.senderIsSelf === opt.value}
                      label={opt.label}
                      onPress={() => chooseSender(opt.value)}
                      border={border}
                      fieldBg={fieldBg}
                      textColor={themeColors.text}
                      secondary={themeColors.secondaryText}
                    />
                  ))}
                </View>
              ) : null}

              {step === 1 ? (
                <View>
                  {showSenderType ? (
                    <>
                      <AppText type={SIXTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text, marginBottom: 10 }}>
                        Recipient type
                      </AppText>
                      {form.sender_type.map((opt) => (
                        <ChoiceRow
                          key={String(opt.value)}
                          checked={formState.senderType === opt.value}
                          label={opt.label}
                          onPress={() => {
                            setFormError("");
                            setFormState((prev) => ({
                              ...prev,
                              senderType: opt.value,
                              firstName: opt.value === "PERSONAL" ? prev.firstName : "",
                              lastName: opt.value === "PERSONAL" ? prev.lastName : "",
                              companyName: opt.value === "COMPANY" ? prev.companyName : "",
                            }));
                          }}
                          border={border}
                          fieldBg={fieldBg}
                          textColor={themeColors.text}
                          secondary={themeColors.secondaryText}
                        />
                      ))}
                    </>
                  ) : null}

                  {showPersonalName || showCompany ? (
                    <AppText type={SIXTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text, marginTop: 8, marginBottom: 10 }}>
                      Recipient details
                    </AppText>
                  ) : null}

                  {showPersonalName ? (
                    <>
                      <TextField
                        label="First name"
                        value={formState.firstName}
                        onChangeText={(text) => setFormState((prev) => ({ ...prev, firstName: text }))}
                        border={border}
                        fieldBg={fieldBg}
                        textColor={themeColors.text}
                        secondary={themeColors.secondaryText}
                      />
                      <TextField
                        label="Last name"
                        value={formState.lastName}
                        onChangeText={(text) => setFormState((prev) => ({ ...prev, lastName: text }))}
                        border={border}
                        fieldBg={fieldBg}
                        textColor={themeColors.text}
                        secondary={themeColors.secondaryText}
                      />
                    </>
                  ) : null}

                  {showCompany ? (
                    <TextField
                      label="Name (Full Name or Entity Name)"
                      value={formState.companyName}
                      onChangeText={(text) => setFormState((prev) => ({ ...prev, companyName: text }))}
                      border={border}
                      fieldBg={fieldBg}
                      textColor={themeColors.text}
                      secondary={themeColors.secondaryText}
                    />
                  ) : null}

                  {formState.senderIsSelf === true || formState.senderType ? (
                    <View style={styles.field}>
                      <AppText type={TWELVE} weight={MEDIUM} style={{ color: themeColors.secondaryText, marginBottom: 6 }}>
                        Country of Residence
                      </AppText>
                      <TouchableOpacity
                        style={[styles.input, styles.select, { borderColor: border, backgroundColor: fieldBg }]}
                        onPress={() => setCountryOpen(true)}
                        activeOpacity={0.85}
                      >
                        <View style={styles.selectValue}>
                          {selectedCountry?.flag ? <CountryFlag flag={selectedCountry.flag} /> : null}
                          <AppText type={FOURTEEN} style={{ color: countryLabel ? themeColors.text : themeColors.secondaryText, flex: 1 }}>
                            {countryLabel || "Select"}
                          </AppText>
                        </View>
                        <FastImage source={downIcon} style={styles.chevron} resizeMode="contain" tintColor={themeColors.secondaryText} />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {step === 2 ? (
                <View>
                  <AppText type={SIXTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text, marginBottom: 10 }}>
                    Address Type
                  </AppText>
                  {form.source_type.map((opt) => (
                    <ChoiceRow
                      key={String(opt.value)}
                      checked={formState.sourceType === opt.value}
                      label={opt.label}
                      onPress={() => {
                        setFormError("");
                        setFormState((prev) => ({
                          ...prev,
                          sourceType: opt.value,
                          exchangeName: opt.value === "EXCHANGE" ? prev.exchangeName : "",
                        }));
                      }}
                      border={border}
                      fieldBg={fieldBg}
                      textColor={themeColors.text}
                      secondary={themeColors.secondaryText}
                    />
                  ))}
                  {showExchange ? (
                    <TextField
                      label="Exchange name"
                      value={formState.exchangeName}
                      onChangeText={(text) => setFormState((prev) => ({ ...prev, exchangeName: text }))}
                      border={border}
                      fieldBg={fieldBg}
                      textColor={themeColors.text}
                      secondary={themeColors.secondaryText}
                    />
                  ) : null}
                  <TouchableOpacity
                    style={styles.checkRow}
                    onPress={() => setFormState((prev) => ({ ...prev, confirmed: !prev.confirmed }))}
                  >
                    <View style={[styles.check, { borderColor: formState.confirmed ? colors.orangeTheme : border, backgroundColor: formState.confirmed ? colors.orangeTheme : "transparent" }]}>
                      {formState.confirmed ? (
                        <AppText type={TWELVE} weight={BOLD} style={{ color: colors.white }}>
                          ✓
                        </AppText>
                      ) : null}
                    </View>
                    <AppText type={FOURTEEN} style={{ color: themeColors.text, flex: 1 }}>
                      I confirm this information is true and complete.
                    </AppText>
                  </TouchableOpacity>
                </View>
              ) : null}

              {formError ? (
                <AppText type={TWELVE} style={{ color: "#FF3F34", marginTop: 12 }}>
                  {formError}
                </AppText>
              ) : null}
              {retryCredit ? (
                <AppText type={TWELVE} style={{ color: "#FF3F34", marginTop: 8 }}>
                  Submit failed. This withdrawal is still waiting.
                </AppText>
              ) : null}

              <View style={styles.actions}>
                <TouchableOpacity style={[styles.cancelBtn, { borderColor: border }]} onPress={leaveToHistory}>
                  <AppText type={FOURTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>
                    Cancel
                  </AppText>
                </TouchableOpacity>
                {step < LAST_STEP ? (
                  <Button
                    containerStyle={styles.nextBtn}
                    disabled={!canAdvance}
                    onPress={() => {
                      Keyboard.dismiss();
                      setFormError("");
                      setStep((current) => current + 1);
                    }}
                  >
                    Next
                  </Button>
                ) : (
                  <Button containerStyle={styles.nextBtn} disabled={!canAdvance || submitting} loading={submitting} onPress={() => { Keyboard.dismiss(); void onSubmit(); }}>
                    {retryCredit ? "Try again" : "Submit"}
                  </Button>
                )}
              </View>
            </View>
          ) : null}
      </KeyboardAwareScrollView>

      <Modal visible={countryOpen} transparent animationType="slide" onRequestClose={() => setCountryOpen(false)}>
        <View style={styles.sheetRoot}>
          <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={() => setCountryOpen(false)} />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: themeColors.background,
                height: keyboardPad
                  ? Math.max(240, Dimensions.get("window").height - keyboardPad - 8)
                  : Math.min(Dimensions.get("window").height * 0.78, 680),
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: isDark ? "#3A3A3C" : "#D1D5DB" }]} />
            <View style={styles.sheetHead}>
              <AppText type={EIGHTEEN} weight={SEMI_BOLD} style={{ color: themeColors.text }}>
                Select country
              </AppText>
              <TouchableOpacity onPress={() => setCountryOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <AppText type={SIXTEEN} weight={MEDIUM} style={{ color: themeColors.secondaryText }}>
                  Close
                </AppText>
              </TouchableOpacity>
            </View>
            <View style={[styles.searchWrap, { borderColor: border, backgroundColor: fieldBg }]}>
              <FastImage source={searchIcon} style={styles.searchIcon} resizeMode="contain" tintColor={themeColors.secondaryText} />
              <TextInput
                value={countryQuery}
                onChangeText={setCountryQuery}
                placeholder="Search country"
                placeholderTextColor={themeColors.secondaryText}
                style={[styles.searchInput, { color: themeColors.text }]}
                autoCorrect={false}
                autoCapitalize="none"
              />
            </View>
            <FlatList
              style={{ flex: 1 }}
              data={filteredCountries}
              keyExtractor={(item) => String(item.value)}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.countryList}
              ListEmptyComponent={
                <AppText type={FOURTEEN} style={{ color: themeColors.secondaryText, textAlign: "center", marginTop: 28 }}>
                  No country found
                </AppText>
              }
              renderItem={({ item }) => {
                const selected = item.value === formState.country;
                return (
                  <TouchableOpacity
                    activeOpacity={0.75}
                    style={[
                      styles.countryRow,
                      {
                        borderBottomColor: border,
                        backgroundColor: selected ? (isDark ? "rgba(209,170,103,0.12)" : "rgba(209,170,103,0.16)") : "transparent",
                      },
                    ]}
                    onPress={() => {
                      setFormState((prev) => ({ ...prev, country: item.value }));
                      setCountryOpen(false);
                      setCountryQuery("");
                    }}
                  >
                    <CountryFlag flag={item.flag} />
                    <AppText type={FOURTEEN} weight={selected ? SEMI_BOLD : MEDIUM} style={{ color: themeColors.text, flex: 1 }}>
                      {item.label}
                    </AppText>
                    {selected ? (
                      <FastImage source={checkIc} style={styles.checkIcon} resizeMode="contain" tintColor={colors.orangeTheme} />
                    ) : null}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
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
  facts: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 16 },
  choice: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 10,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  field: { marginBottom: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    minHeight: 46,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  select: { justifyContent: "space-between", flexDirection: "row", alignItems: "center" },
  selectValue: { flexDirection: "row", alignItems: "center", flex: 1, gap: 10 },
  chevron: { width: 14, height: 14, marginLeft: 8 },
  checkRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8 },
  check: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { flexDirection: "row", gap: 12, marginTop: 20 },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  nextBtn: { flex: 1, marginTop: 0 },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  countryList: { paddingBottom: 24 },
  countryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 12,
    paddingHorizontal: 12,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
  sheetRoot: { flex: 1, justifyContent: "flex-end" },
  sheetBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 8,
    overflow: "hidden",
  },
  sheetHandle: { width: 42, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 8 },
  sheetHead: {
    paddingHorizontal: 18,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  searchWrap: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 46,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchIcon: { width: 16, height: 16 },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 10 },
  flagEmoji: { fontSize: 22, width: 28, textAlign: "center" },
  flagImage: { width: 28, height: 20, borderRadius: 3 },
  flagSpacer: { width: 28 },
  checkIcon: { width: 16, height: 16 },
});
