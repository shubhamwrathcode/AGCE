import {CommonActions, StackActions} from '@react-navigation/native';
import {DrawerActions} from '@react-navigation/native';

let navigator: any;
let navigationReady = false;
const navigationReadyWaiters: Array<() => void> = [];

function setTopLevelNavigator(navigatorRef: any) {
  navigator = navigatorRef;
}

function setNavigationReady() {
  navigationReady = true;
  const pending = navigationReadyWaiters.splice(0, navigationReadyWaiters.length);
  pending.forEach(task => {
    try {
      task();
    } catch {
      // A notification route must not break the navigator.
    }
  });
}

function isNavigationReady() {
  return navigationReady && !!navigator;
}

function runWhenNavigationReady(task: () => void) {
  if (isNavigationReady()) {
    try {
      task();
    } catch {
      // A notification route must not break the navigator.
    }
    return;
  }
  navigationReadyWaiters.push(task);
}

function navigate(routeName: string, params?: object) {
  navigator.dispatch(
    CommonActions.navigate({
      name: routeName,
      params: params,
    }),
  );
}
function pop(n = 1) {
  navigator.dispatch(StackActions.pop(n));
}
function push(routeName: string) {
  navigator.dispatch(StackActions.push(routeName));
}
function reset(route: string) {
  navigator.dispatch(
    CommonActions.reset({
      index: 0,
      routes: [{name: route}],
    }),
  );
}

/** Reset to main app (bottom tabs) without going back to Login. Root has only NAVIGATION_AUTH_LOADING_STACK, so we set nested state. */
function resetToMainApp(mainAppRouteName: string) {
  navigator.dispatch(
    CommonActions.reset({
      index: 0,
      routes: [
        {
          name: 'NAVIGATION_AUTH_LOADING_STACK',
          state: {
            index: 0,
            routes: [{ name: mainAppRouteName }],
          },
        },
      ],
    }),
  );
}

function resetToAuthCddScreen(cddRouteName: string) {
  navigator.dispatch(
    CommonActions.reset({
      index: 0,
      routes: [
        {
          name: 'NAVIGATION_AUTH_LOADING_STACK',
          state: {
            index: 0,
            routes: [
              {
                name: 'NAVIGATION_AUTH_STACK',
                state: {
                  index: 0,
                  routes: [{ name: cddRouteName }],
                },
              },
            ],
          },
        },
      ],
    }),
  );
}

function goBack() {
  navigator.dispatch(CommonActions.goBack());
  // navigator._navigation.goBack();
}
function openDrawer() {
  navigator.dispatch(DrawerActions.openDrawer());
}
function closeDrawer() {
  navigator.dispatch(DrawerActions.closeDrawer());
}

function replace(routeName: string, params?: object) {
  navigator.dispatch(StackActions.replace(routeName, params));
}
// add other navigation functions that you need and export them

export default {
  goBack,
  navigate,
  setTopLevelNavigator,
  setNavigationReady,
  isNavigationReady,
  runWhenNavigationReady,
  openDrawer,
  closeDrawer,
  pop,
  reset,
  resetToMainApp,
  resetToAuthCddScreen,
  push,
  replace,
};
