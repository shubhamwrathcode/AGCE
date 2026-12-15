import React, { useEffect, useMemo, useRef, useState } from "react";
import FastImage from "react-native-fast-image";
import { ActivityIndicator, Keyboard, Linking, Platform, ScrollView, StyleSheet, View } from "react-native";
import { isValidPhoneNumber } from "libphonenumber-js";
import { GoogleSignin, statusCodes } from "@react-native-google-signin/google-signin";
import Recaptcha from "react-native-recaptcha-that-works";
import type { RecaptchaRef } from "react-native-recaptcha-that-works";
import { prepareGoogleSignIn } from "../../helper/googleSignIn";
import { FORGOT_PASSWORD_SCREEN, REGISTER_SCREEN, WELCOME_SCREEN } from "../../navigation/routes";
import { AppSafeAreaView, AppText, Button, ELEVEN, FIFTEEN, FOURTEEN, Input, MEDIUM, TEN, THIRD, THIRTEEN, TWELVE } from "../../shared";
import KeyBoardAware from "../../shared/components/KeyboardAware";
import { authStyles } from "./authStyles";
import { showError } from "../../helper/logger";
import { isAppleSignInCancelled, isAppleSignInSuperseded, performAppleSignIn, buildAppleThirdPartyBody, appleSignInErrorMessage } from "../../helper/appleSignIn";
import { useAppDispatch, useAppSelector } from "../../store/hooks";
import {
  googleLogin,
  login,
  passkeyDiscoverableLogin,
  verifyPasskeyLogin,
  type LoginThunkResult,
} from "../../actions/authActions";
import { Passkey } from "react-native-passkey";
import TouchableOpacityView from "../../shared/components/TouchableOpacityView";
import { getEmailDomainSuggestions } from "../../helper/emailDomainSuggest";
import { checkValue, validateEmail } from "../../helper/utility";
import { useTheme } from "../../hooks/useTheme";
import { setLoading, setPasskeyCancelled } from "../../slices/authSlice";
import { apple, googleIcon, passkey_login } from "../../helper/ImageAssets";
import { AuthEmailPhoneTabBar, AuthHeader, AuthPhoneInput } from "../../shared/components";
import NavigationService from "../../navigation/NavigationService";
import { colors } from "../../theme/colors";
import { appOperation } from "../../appOperation";
import { CAPTCHA_BASE_URL, CAPTCHA_SITE_KEY } from "../../helper/Constants";

const Login = (): JSX.Element => {
  const dispatch = useAppDispatch();
  const { colors: themeColors, isDark } = useTheme();
  const isLoading = useAppSelector((state) => state.auth.isLoading);
  const showButtonLoading = useAppSelector((state) => state.auth.isLoading && state.auth.loadingFor !== 'otp');
  const passwordInput = useRef<any>(null);
  const [signUpId, setSignUpId] = useState("");
  const [password, setPassword] = useState<string>("");
  const [isPasswordVisible, setIsPasswordVisible] = useState(true);
  const [index, setIndex] = useState(0);
  const [showPassField, setShowPassField] = useState(false);
  const [countryCode, setCountryCode] = useState(["91"]);
  const [country, setCountry] = useState("IN");
  const [isValid, setIsValid] = useState(false);
  const [identifierError, setIdentifierError] = useState(false);
  const [passwordError, setPasswordError] = useState(false);
  const [isGoogleSignInInProgress, setIsGoogleSignInInProgress] =
    useState(false);
  const [isAppleSignInInProgress, setIsAppleSignInInProgress] = useState(false);
  const [isPasskeySignInInProgress, setIsPasskeySignInInProgress] = useState(false);
  const [emailSuggestListVisible, setEmailSuggestListVisible] = useState(false);
  const emailSuggestBlurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recaptchaRef = useRef<RecaptchaRef>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);

  const clearEmailSuggestBlurTimer = () => {
    if (emailSuggestBlurTimer.current) {
      clearTimeout(emailSuggestBlurTimer.current);
      emailSuggestBlurTimer.current = null;
    }
  };

  const emailDomainSuggestions = useMemo(
    () => (index === 0 ? getEmailDomainSuggestions(signUpId) : []),
    [index, signUpId]
  );

  useEffect(() => {
    return () => clearEmailSuggestBlurTimer();
  }, []);

  const resetLoginCaptcha = () => {
    setCaptchaToken(null);
  };

  /** After Login press: CAPTCHA modal runs, then login API. No on-screen CAPTCHA field. */
  const pendingLoginAfterCaptcha = useRef(false);

  useEffect(() => {
    setSignUpId("");
    setPassword("");
    setIdentifierError(false);
    setPasswordError(false);
    setEmailSuggestListVisible(false);
    setCaptchaToken(null);
    pendingLoginAfterCaptcha.current = false;
    setShowPassField(false);
  }, [index]);

  useEffect(() => {
    return () => {
      setIsGoogleSignInInProgress(false);
      setIsPasskeySignInInProgress(false);
    };
  }, []);

  const signInWithPasskey = async () => {
    // Prevent multiple simultaneous calls
    if (isPasskeySignInInProgress || isGoogleSignInInProgress || isAppleSignInInProgress) {
      console.log('[Passkey] Sign-in already in progress, skipping duplicate tap');
      return;
    }

    if (!Passkey.isSupported()) {
      showError('Passkeys are not supported on this device');
      return;
    }

    try {
      console.log('==================== [Passkey Flow START] ====================');
      setIsPasskeySignInInProgress(true);
      const result = await dispatch(passkeyDiscoverableLogin());
      console.log('==================== [Passkey Flow COMPLETED] ====================', { result });
    } catch (error: any) {
      console.error('==================== [Passkey Flow UI ERROR] ====================', error);
      showError(error?.message || 'Passkey authentication failed');
    } finally {
      setIsPasskeySignInInProgress(false);
      console.log('==================== [Passkey Flow END] ====================');
    }
  };

  const signInWithGoogle = async () => {
    // Prevent multiple simultaneous calls
    // if (isGoogleSignInInProgress) {
    //   console.log(
    //     "Google Sign-In already in progress, ignoring duplicate call"
    //   );
    //   return;
    // }

    // Toast.showWithGravity("Coming soon", Toast.SHORT, Toast.BOTTOM);
    // return;

    try {
      console.log("Starting Google Sign-In...");
      setIsGoogleSignInInProgress(true);
      dispatch(setLoading(true));
      await prepareGoogleSignIn();
      const account = await GoogleSignin.signIn();
      console.log("Native Google account:", account);

      // Fetch short-lived OAuth access token (Android only; iOS returns null)
      const tokens = await GoogleSignin.getTokens();
      console.log("Google tokens:", tokens);

      let data = {
        Token: tokens?.accessToken || tokens?.idToken || account?.data?.idToken,
        type: 'google',
      };

      dispatch(googleLogin(data));
      // await api.post('/login', userData);
    } catch (error: any) {
      console.warn("Google Sign In Error:", error?.code, error?.message, error);

      // Handle specific error types
      if (
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof error.message === "string" &&
        error.message.includes("User cancelled flow")
      ) {
        showError("Google Sign-In was cancelled");
      } else if (error.message && error.message.includes("Network error")) {
        showError("Network error. Please check your internet connection.");
      } else if (error.message && error.message.includes("Invalid client")) {
        showError(
          "Google Sign-In configuration error. Please contact support."
        );
      } else if (error?.code === statusCodes.SIGN_IN_CANCELLED) {
        showError("Google Sign-In was cancelled");
      } else if (error?.code === statusCodes.IN_PROGRESS) {
        showError("Google Sign-In already in progress");
      } else if (
        (error as { code?: string })?.code ===
        statusCodes.PLAY_SERVICES_NOT_AVAILABLE
      ) {
        showError("Google Play Services not available or outdated");
      } else {
        const fallbackMessage =
          (typeof error === "string" && error) ||
          error?.message ||
          error?.error ||
          error?.error_description ||
          "Google Sign-In failed. Please try again.";
        showError(fallbackMessage);
      }
    } finally {
      setIsGoogleSignInInProgress(false);
      dispatch(setLoading(false));
    }
  };

  const appleAttemptRef = useRef(0);

  const signInWithApple = async () => {
    if (isGoogleSignInInProgress || isPasskeySignInInProgress) {
      return;
    }
    const attempt = ++appleAttemptRef.current;
    let superseded = false;
    try {
      setIsAppleSignInInProgress(true);
      dispatch(setLoading(true));
      const apple = await performAppleSignIn();
      if (attempt !== appleAttemptRef.current) return;
      const data = buildAppleThirdPartyBody(apple);
      console.log("[Login] Apple third-party-login payload", {
        type: data.type,
        codeLength: data.code?.length,
        tokenLength: data.Token?.length,
      });
      await dispatch(googleLogin(data));
    } catch (error: any) {
      if (attempt !== appleAttemptRef.current || isAppleSignInSuperseded(error)) {
        superseded = true;
        return;
      }
      console.warn("[Login] Apple Sign-In Error:", error?.code, error?.message, error);
      if (isAppleSignInCancelled(error)) {
        showError("Apple Sign-In was cancelled");
        return;
      }
      showError(appleSignInErrorMessage(error));
    } finally {
      if (!superseded && attempt === appleAttemptRef.current) {
        setIsAppleSignInInProgress(false);
        dispatch(setLoading(false));
      }
    }
  };

  const getNormalizedLoginId = () => {
    if (index === 0) {
      return String(signUpId || "").trim();
    }
    return String(signUpId || "").replace(/\D/g, "").replace(/^0+/, "") || "";
  };

  const onLogin = async (captchaOverride?: string | null) => {
    const token = captchaOverride ?? captchaToken ?? "";
    const normalizedId = getNormalizedLoginId();
    console.log("[Login][onLogin] button press", {
      email_or_phone: normalizedId,
      index,
      passwordLength: String(password || "").length,
      hasCaptcha: !!token,
    });
    const result = (await dispatch(
      login({
        email_or_phone: normalizedId,
        password,
        token,
      })
    )) as LoginThunkResult;
    console.log("[Login][onLogin] thunk result", result);
    setPasswordError(false);
    setIdentifierError(false);
    if (!result?.success) {
      // Re-verify CAPTCHA after failed login
      resetLoginCaptcha();
      pendingLoginAfterCaptcha.current = false;
      if (result.highlightPasswordField) setPasswordError(true);
      if (result.highlightIdentifierField) setIdentifierError(true);
    }
  };

  /**
   * Flow: identifier → password → CAPTCHA modal → login API.
   * CAPTCHA is not shown as a separate form field.
   */
  const onSubmit = () => {
    if (!password) {
      setPasswordError(true);
      showError(checkValue("Please Enter Password"));
      return;
    }
    setPasswordError(false);
    Keyboard.dismiss();

    if (CAPTCHA_SITE_KEY && !captchaToken) {
      pendingLoginAfterCaptcha.current = true;
      recaptchaRef.current?.open();
      return;
    }

    void onLogin();
  };

  const validateEmailOrUsername = (raw: string) => {
    const id = String(raw || "").trim();
    if (!id) {
      setIdentifierError(true);
      showError("Please enter your email or username");
      return false;
    }
    setIdentifierError(false);
    if (id.includes("@")) {
      if (!validateEmail(id)) {
        setIdentifierError(true);
        showError("Please enter a valid email address");
        return false;
      }
      return true;
    }
    if (id.length < 3) {
      setIdentifierError(true);
      showError("Username must be at least 3 characters");
      return false;
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
      setIdentifierError(true);
      showError("Username contains invalid characters");
      return false;
    }
    return true;
  }; const parseIdentifierCheckResponse = (res: any, purpose: string = "signup") => {
    const isLogin = String(purpose || "signup").trim().toLowerCase() === "login";

    if (res == null) {
      return { ok: false, exists: null, code: null, message: "No response from server." };
    }

    const referral = res.referral;
    if (
      referral &&
      typeof referral === "object" &&
      referral.success === false
    ) {
      return {
        ok: false,
        exists: null,
        code: referral.code || "INVALID_REFERRAL_CODE",
        message: referral.message || "Referral code is invalid.",
      };
    }

    if (res.success === true) {
      return { ok: true, exists: isLogin, code: null, message: res.message || null };
    }

    return {
      ok: false,
      exists: isLogin ? false : true,
      code: res.code || null,
      message: res.message || (isLogin ? "User not found" : "Email already exists"),
    };
  };





  const changeInput = (val: any) => {
    setSignUpId(val);
    setShowPassField(false);
    setCaptchaToken(null);
    if (identifierError) setIdentifierError(false);
    if (index === 0) {
      const raw = String(val || "").trim();
      if (!raw) {
        setIsValid(false);
        return;
      }
      if (raw.includes("@")) {
        setIsValid(validateEmail(raw));
      } else {
        setIsValid(raw.length >= 3 && /^[a-zA-Z0-9._-]+$/.test(raw));
      }
    } else if (index === 1) {
      // Mobile tab (second)
      const digits = String(val || "").replace(/\D/g, "").replace(/^0+/, "");
      const fullPhone = `${countryCode?.[0] ? `+${countryCode[0]}` : "+91"}${digits}`;
      const valid = isValidPhoneNumber(fullPhone);
      setIsValid(valid);
    }
  };

  const applyEmailDomain = (domain: string) => {
    clearEmailSuggestBlurTimer();
    const s = String(signUpId || "");
    const at = s.indexOf("@");
    if (at < 0) return;
    changeInput(`${s.slice(0, at)}@${domain}`);
    setEmailSuggestListVisible(false);
  };

  const onNext = async () => {
    if (index === 0) {
      if (!validateEmailOrUsername(signUpId)) return;
    } else {
      const digits = String(signUpId || "").replace(/\D/g, "").replace(/^0+/, "");
      if (!digits) {
        setIdentifierError(true);
        showError("Please enter your phone number");
        return;
      }
      setIdentifierError(false);
      const fullPhone = `${countryCode?.[0] ? `+${countryCode[0]}` : "+91"}${digits}`;
      if (!isValidPhoneNumber(fullPhone)) {
        setIdentifierError(true);
        showError("Please enter a valid phone number for the selected country");
        return;
      }
      if (digits !== signUpId) {
        setSignUpId(digits);
      }
    }
    const normalizedId = getNormalizedLoginId();
    const identifierKind = index === 1 ? "phone" : normalizedId.includes("@") ? "email" : "username";

    const payload = {
      identifier: normalizedId,
      kind: identifierKind,
      purpose: "login",
      countryCode: index === 1 ? (countryCode?.[0] ? `+${countryCode[0]}` : "+91") : undefined,
    };

    console.log("[Login][onNext] checkIdentifier payload:", JSON.stringify(payload));

    dispatch(setLoading(true));
    try {
      const loginCheck: any = await appOperation.guest.checkIdentifier(payload);

      console.log("[Login][onNext] checkIdentifier response:", JSON.stringify(loginCheck));

      const accountCheck = parseIdentifierCheckResponse(loginCheck, "login");
      if (!accountCheck.ok) {
        setIdentifierError(true);
        showError(accountCheck.message || "User not found");
        dispatch(setLoading(false));
        return;
      }
      if (!accountCheck.exists) {
        setIdentifierError(true);
        showError(accountCheck.message || "User not found");
        dispatch(setLoading(false));
        return;
      }
      setIdentifierError(false);

    } catch (e: any) {
      // console.log("====== LOGIN ON NEXT - checkIdentifier ERROR ======");
      console.log(e);

      const errorObj = {
        success: false,
        code: e?.code || null,
        message: e?.message || e?.data?.message || "Could not verify account. Please try again."
      };

      const accountCheck = parseIdentifierCheckResponse(errorObj, "login");
      if (!accountCheck.ok) {
        setIdentifierError(true);
        showError(accountCheck.message || "User not found");
        dispatch(setLoading(false));
        return;
      }
      if (!accountCheck.exists) {
        setIdentifierError(true);
        showError(accountCheck.message || "User not found");
        dispatch(setLoading(false));
        return;
      }
      setIdentifierError(true);
      showError(accountCheck.message);
      dispatch(setLoading(false));
      return;
    }
    dispatch(setLoading(false));

    // Web Parity: If Passkey is supported, attempt silent passkey login before showing password
    console.log("[Login][onNext] Passkey.isSupported:", Passkey.isSupported());
    if (Passkey.isSupported()) {
      setIsPasskeySignInInProgress(true);
      console.log("[Login][onNext] Attempting verifyPasskeyLogin(silent=true) for:", normalizedId);
      const passkeyResult = await dispatch(verifyPasskeyLogin(normalizedId, true));
      setIsPasskeySignInInProgress(false);
      if (passkeyResult) {
        console.log("[Login][onNext] PASSKEY SUCCESS - user logged in, stopping flow");
        dispatch(setPasskeyCancelled(false));
        return;
      }
      console.log("[Login][onNext] PASSKEY FAILED/CANCELLED - showing password field");
      dispatch(setPasskeyCancelled(true));
    } else {
      console.log("[Login][onNext] Passkey not supported - showing password field directly");
    }

    console.log("[Login][onNext] setShowPassField(true)");
    setShowPassField(true);
  };

  const openSupport = () => {
    Linking.openURL("https://arabglobal.ae/help_center").catch(() => { });
  };

  return (
    <AppSafeAreaView style={{ backgroundColor: themeColors.background }}>
      <KeyBoardAware style={{ paddingHorizontal: 20 }}>
        <AuthHeader
          onSupportPress={openSupport}
          onClosePress={() => NavigationService.navigate(WELCOME_SCREEN)}
          title="Log In"
        />
        <View style={{ marginTop: 16 }}>
          <AuthEmailPhoneTabBar
            tabs={["Email/Username", "Phone"]}
            index={index}
            onChange={(i: number) => {
              setIndex(i);
              setShowPassField(false);
              setCaptchaToken(null);
              pendingLoginAfterCaptcha.current = false;
            }}
          />

          {index === 1 ? (
            <AuthPhoneInput
              value={signUpId}
              onChangeText={(text: string) => changeInput(text)}
              placeholder={"Enter phone number"}
              hasError={identifierError}
              onSelectCountry={setCountryCode}
              onCountry={setCountry}
              country={country}
              countryCode={countryCode}
              maxLength={15}
              onFocus={() => { }}
              onBlur={() => { }}
              onSubmitEditing={() => { }}
              onEndEditing={() => { }}
            />
          ) : (
            <View style={[authStyles.mobileContainer, styles.emailSuggestWrap]}>
              <Input
                placeholder={"Enter email or username"}
                value={signUpId}
                onChangeText={(text) => changeInput(text)}
                keyboardType={"email-address"}
                autoCapitalize="none"
                returnKeyType="next"
                onfocus={() => {
                  clearEmailSuggestBlurTimer();
                  setEmailSuggestListVisible(true);
                }}
                onBlur={() => {
                  clearEmailSuggestBlurTimer();
                  emailSuggestBlurTimer.current = setTimeout(() => {
                    setEmailSuggestListVisible(false);
                    emailSuggestBlurTimer.current = null;
                  }, 200);
                }}
                onSubmitEditing={() => { }}
                onEndEditing={() => { }}
                hasError={identifierError}
                mainContainer={[authStyles.mobileInput, styles.emailFieldMain]}
                maxLength={100}
              />
              {emailSuggestListVisible && emailDomainSuggestions.length > 0 ? (
                <View
                  style={[
                    styles.emailSuggestList,
                    {
                      backgroundColor: themeColors.input,
                      borderColor: themeColors.border,
                    },
                  ]}
                >
                  <ScrollView
                    keyboardShouldPersistTaps="handled"
                    nestedScrollEnabled
                    style={styles.emailSuggestScroll}
                  >
                    {emailDomainSuggestions.map((domain) => (
                      <TouchableOpacityView
                        key={domain}
                        style={styles.emailSuggestRow}
                        onPress={() => applyEmailDomain(domain)}
                      >
                        <AppText type={FOURTEEN} style={{ color: themeColors.text }}>
                          @{domain}
                        </AppText>
                      </TouchableOpacityView>
                    ))}
                  </ScrollView>
                </View>
              ) : null}
            </View>
          )}

          {/* Web parity: Bind IP + Forgot Password row (identifier step). */}


          {!showPassField && (
            <Button
              children={"Next"}
              disabled={false}
              onPress={onNext}
              loading={showButtonLoading && !isGoogleSignInInProgress}
              containerStyle={{ marginTop: 18, backgroundColor: themeColors.button }}
            />
          )}

          {showPassField && (
            <>
              <Input
                placeholder={"Enter password"}
                value={password}
                onChangeText={(text) => {
                  if (passwordError) setPasswordError(false);
                  setPassword(text);
                  // New password → must complete CAPTCHA again before login API
                  if (captchaToken) resetLoginCaptcha();
                }}
                autoCapitalize="none"
                secureTextEntry={isPasswordVisible}
                assignRef={(input: any) => {
                  passwordInput.current = input;
                }}
                returnKeyType="done"
                isSecure
                hasError={passwordError}
                onPressVisible={() => setIsPasswordVisible(!isPasswordVisible)}
                onSubmitEditing={onSubmit}
              />

              {/* Web parity: Bind IP + Forgot Password row (password step). */}
              <View style={styles.bindRow}>
                <AppText
                  type={THIRTEEN}
                  weight={MEDIUM}
                  style={{ color: themeColors.text, }}
                  onPress={() => NavigationService.navigate(FORGOT_PASSWORD_SCREEN)}
                >
                  Forgot Password?
                </AppText>
              </View>

              <Button
                children={"Login"}
                disabled={false}
                onPress={onSubmit}
                loading={showButtonLoading && !isGoogleSignInInProgress}
                containerStyle={{ marginTop: 30, backgroundColor: themeColors.button }}
                titleStyle={{ color: themeColors.buttonText }}
              />
            </>
          )}

          {/* CAPTCHA is never shown as a form field — opens only after Login press. */}
          {CAPTCHA_SITE_KEY ? (
            <Recaptcha
              ref={recaptchaRef}
              siteKey={CAPTCHA_SITE_KEY}
              baseUrl={CAPTCHA_BASE_URL}
              size="normal"
              theme={isDark ? "dark" : "light"}
              onVerify={(token) => {
                setCaptchaToken(token);
                const shouldLogin = pendingLoginAfterCaptcha.current;
                pendingLoginAfterCaptcha.current = false;
                if (shouldLogin) {
                  void onLogin(token);
                }
              }}
              onExpire={() => {
                setCaptchaToken(null);
              }}
              onError={() => {
                setCaptchaToken(null);
                pendingLoginAfterCaptcha.current = false;
                showError("CAPTCHA failed. Please try again.");
              }}
              onClose={() => {
                // Library calls onClose before onVerify on success — defer cancel so verify can still login.
                setTimeout(() => {
                  pendingLoginAfterCaptcha.current = false;
                }, 0);
              }}
            />
          ) : null}
        </View>
        <View style={styles.socialSection}>
          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: themeColors.border }]} />
            <AppText type={THIRTEEN} style={{ color: themeColors.secondaryText }}>
              Or login with
            </AppText>
            <View style={[styles.dividerLine, { backgroundColor: themeColors.border }]} />
          </View>

          <TouchableOpacityView
            style={[styles.socialPill, { borderColor: themeColors.border }]}
            onPress={signInWithPasskey}
            disabled={isGoogleSignInInProgress || isAppleSignInInProgress || isPasskeySignInInProgress || isLoading}
          >
            {isPasskeySignInInProgress ? (
              <ActivityIndicator size={"small"} color={themeColors.text} />
            ) : (
              <FastImage source={passkey_login} resizeMode="contain" style={styles.socialBrandIcon} tintColor={isDark ? colors.white : colors.black} />
            )}
            <AppText type={FIFTEEN} weight={MEDIUM} style={{ color: isDark ? colors.white : themeColors.secondaryText }}>
              Continue with Passkey
            </AppText>
          </TouchableOpacityView>

          <TouchableOpacityView
            style={[styles.socialPill, { borderColor: themeColors.border }]}
            onPress={signInWithGoogle}
            disabled={isGoogleSignInInProgress || isAppleSignInInProgress || isPasskeySignInInProgress || isLoading}
          >
            {isGoogleSignInInProgress ? (
              <ActivityIndicator size={"small"} color={themeColors.text} />
            ) : (
              <FastImage source={googleIcon} resizeMode="contain" style={styles.socialBrandIcon} />
            )}
            <AppText type={FIFTEEN} weight={MEDIUM} style={{ color: isDark ? colors.white : themeColors.secondaryText }}>
              Continue with Google
            </AppText>
          </TouchableOpacityView>

          {Platform.OS === "ios" ? (
            <TouchableOpacityView
              style={[styles.socialPill, { borderColor: themeColors.border }]}
              onPress={signInWithApple}
              disabled={isGoogleSignInInProgress || isAppleSignInInProgress || isPasskeySignInInProgress || isLoading}
            >
              {isAppleSignInInProgress ? (
                <ActivityIndicator size={"small"} color={themeColors.text} />
              ) : (
                <FastImage source={apple}
                  tintColor={isDark ? colors.white : colors.black}
                  resizeMode="contain" style={styles.socialBrandIcon} />
              )}
              <AppText type={FIFTEEN} weight={MEDIUM} style={{ color: isDark ? colors.white : themeColors.secondaryText }}>
                Continue with Apple
              </AppText>
            </TouchableOpacityView>
          ) : null}

          <TouchableOpacityView
            style={styles.createAccountWrap}
            onPress={() => NavigationService.navigate(REGISTER_SCREEN)}
          >
            <AppText type={FOURTEEN} weight={MEDIUM} style={{ color: themeColors.text, textDecorationLine: "underline" }}>
              Create a AGCX Account
            </AppText>
          </TouchableOpacityView>
        </View>
      </KeyBoardAware>
    </AppSafeAreaView >
  );
};

const styles = StyleSheet.create({
  socialSection: {
    marginTop: 18,
    paddingBottom: 24,
    gap: 14,
  },
  bindRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  bindLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  socialPill: {
    borderWidth: 1,
    borderRadius: 999,
    minHeight: 53,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  socialBrandIcon: {
    width: 26,
    height: 26,
  },
  createAccountWrap: {
    marginTop: 2,
    alignItems: "center",
  },
  emailFieldMain: {
    flex: 0,
    alignSelf: "stretch",
    width: "100%",
    marginBottom: 0,
  },
  emailSuggestWrap: {
    zIndex: 10,
    flexDirection: "column",
    alignItems: "stretch",
    alignSelf: "stretch",
    width: "100%",
    justifyContent: "flex-start",
    marginBottom: 12,
  },
  emailSuggestList: {
    marginTop: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    maxHeight: 220,
    overflow: "hidden",
  },
  emailSuggestScroll: {
    maxHeight: 220,
  },
  emailSuggestRow: {
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
});

export default Login;
