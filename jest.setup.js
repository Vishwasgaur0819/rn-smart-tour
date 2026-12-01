/**
 * Pays React Native's one-off start-up cost before any test starts.
 *
 * The first render in a test file is slow: React Native loads most modules lazily
 * and sets up its view internals (Text, ScrollView, Modal, Animated, touchables)
 * the first time they render, which means transforming a lot of code on a cold Jest
 * cache, and more with --coverage. That cost used to land in the first rendering
 * test of each file and count against its 15 s timeout (about 1.5 s on an idle
 * machine, past 15 s on a busy one or a slow CI runner).
 *
 * This file runs after the test framework is set up (setupFilesAfterEnv), so it can
 * render a throwaway tree in a `beforeAll` with its own, generous timeout.
 */
const React = require('react');
const { render } = require('@testing-library/react-native');
const {
  Animated,
  AppState,
  BackHandler,
  Dimensions,
  FlatList,
  Keyboard,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} = require('react-native');

// Loaded on first access, but not rendered below.
void [AppState, BackHandler, Dimensions, Keyboard, StyleSheet, useWindowDimensions];

const WARM_UP_TIMEOUT_MS = 120000;

beforeAll(() => {
  const h = React.createElement;
  const view = render(
    h(
      View,
      null,
      h(Text, null, 'warm-up'),
      h(TouchableOpacity, null, h(Text, null, 'button')),
      h(ScrollView, null, h(View)),
      h(FlatList, { data: [1], renderItem: () => h(View), keyExtractor: String }),
      h(Animated.View, { style: { opacity: new Animated.Value(1) } }),
      h(Modal, { visible: true, transparent: true }, h(View)),
    ),
  );
  view.unmount();
}, WARM_UP_TIMEOUT_MS);
