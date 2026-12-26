import { Platform } from 'react-native';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID } from './Constants';

let configured = false;

export function configureGoogleSignIn() {
  if (configured) {
    return;
  }
  try {
    GoogleSignin.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID,
      iosClientId: GOOGLE_IOS_CLIENT_ID,
      offlineAccess: true,
      forceCodeForRefreshToken: true,
    });
    configured = true;
  } catch (e) {
    // console.warn('GoogleSignin.configure error', e);
  }
}

export async function prepareGoogleSignIn() {
  configureGoogleSignIn();
  if (Platform.OS === 'android') {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  }
}

/**
 * Android keeps the last chosen Google account and skips the account list, so
 * "Add another account" never appears. Signing out first clears that choice and
 * opens the picker, which includes adding an account.
 */
export async function signInGoogleAccount() {
  await prepareGoogleSignIn();
  if (Platform.OS === 'android') {
    try {
      await GoogleSignin.signOut();
    } catch (e) {
      // console.warn('[Google Sign-In] signOut before account picker failed', e);
    }
  }
  const account = await GoogleSignin.signIn();
  if (account.type === 'cancelled') {
    const error = new Error('User cancelled flow');
    (error as Error & { code?: string }).code = statusCodes.SIGN_IN_CANCELLED;
    throw error;
  }
  return account;
}

/**
 * Token sent to the backend. The access token comes first, as in the original
 * login flow; the ID token is only a fallback when Google returns no access token.
 */
export async function getGoogleAuthToken(
  account: Awaited<ReturnType<typeof signInGoogleAccount>>,
): Promise<string> {
  const tokens = await GoogleSignin.getTokens();
  const token = tokens?.accessToken || tokens?.idToken || account?.data?.idToken;
  if (!token) {
    throw new Error('Google did not return a sign-in token. Please try again.');
  }
  return token;
}
