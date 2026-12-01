/**
 * Loads the React Native parts the library and its tests use before any test
 * starts.
 *
 * React Native loads most exports lazily, on first access. On a cold Jest cache
 * (and slower still with --coverage), that first load means transforming a lot
 * of React Native code, and it used to happen inside the first test of each file
 * that renders, counting against that test's timeout. On a busy machine or CI
 * runner it went over 15 s and the test failed. Setup files run outside test
 * timeouts, so the cost is paid here instead.
 */
const RN = require('react-native');

[
  'Animated',
  'AppState',
  'BackHandler',
  'Dimensions',
  'FlatList',
  'Keyboard',
  'Modal',
  'ScrollView',
  'StyleSheet',
  'Text',
  'TouchableOpacity',
  'View',
  'useWindowDimensions',
].forEach(name => {
  if (RN[name] === undefined) {
    throw new Error(`jest.setup.js: react-native has no export "${name}"`);
  }
});
