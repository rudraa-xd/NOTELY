jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), replace: jest.fn() },
  useIsFocused: () => true,
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => undefined),
  deactivateKeepAwake: jest.fn(async () => undefined),
}));
beforeEach(() => jest.clearAllMocks());
// Icons are decoration. The font loader needs native assets.
jest.mock('@expo/vector-icons/Feather', () => () => null);
// The ripple is drawn by Android and has no counterpart in the test renderer.
jest.mock('react-native/Libraries/Components/Pressable/useAndroidRippleForView', () => ({
  __esModule: true,
  default: () => null,
}));
