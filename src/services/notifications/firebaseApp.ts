import firebase from '@react-native-firebase/app';

export function isFirebaseReady(): boolean {
  try {
    return Array.isArray(firebase.apps) && firebase.apps.length > 0;
  } catch (error) {
    if (__DEV__) {
      console.log('[Push] Firebase is not ready', error);
    }
    return false;
  }
}
