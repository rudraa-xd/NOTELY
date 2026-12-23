// npm installs these only as peers of expo-router's drawer, which the app does not use. Linking them
// would add unused native code, at versions outside the ones Expo SDK 58 supports.
const unused = ['react-native-gesture-handler', 'react-native-reanimated', 'react-native-worklets'];

module.exports = {
  dependencies: Object.fromEntries(unused.map((name) => [name, { platforms: { android: null, ios: null } }])),
};
