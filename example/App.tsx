/**
 * rn-smart-tour example app.
 *
 * Opens on the Showcase (./Showcase.tsx): a small app with a tour, a hotspot, a
 * Smart Tip and a checklist, using the built-in UI. "More demos" leads to the
 * developer screens below.
 *
 * The developer screens mirror a typical production setup (React Navigation native-stack, a FlatList,
 * persisted seen state) and exercises one behaviour per tour: auto-start,
 * auto-scroll inside a FlatList, a tour that moves between screens, a step whose
 * target is missing, and two screens that both have a target named "title".
 * The Dashboard and Customers screens mirror an enterprise app: a horizontal KPI
 * row inside a scrolling page, and a long list whose item isn't rendered yet.
 * User A / User B switch whose seen tours are used.
 */
import { createContext, useContext, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  scrollToIndexFailedHandler,
  TourChecklist,
  TourHotspot,
  TourOverlayHost,
  TourSmartTip,
  TourProvider,
  TourScrollable,
  TourScrollView,
  TourTarget,
  useTour,
} from 'rn-smart-tour';
import type { Checklist, StorageAdapter, Tour, TourEvent } from 'rn-smart-tour';
import { NavigationTourScope } from 'rn-smart-tour/react-navigation';
import {
  SHOWCASE_CHECKLISTS,
  SHOWCASE_TOURS,
  ShowcaseScreen,
} from './Showcase';

type RootStack = {
  Showcase: undefined;
  Home: undefined;
  Details: undefined;
  Dashboard: undefined;
  Customers: undefined;
};
const Stack = createNativeStackNavigator<RootStack>();
const navigationRef = createNavigationContainerRef<RootStack>();

const TOURS: Record<string, Tour> = {
  ...SHOWCASE_TOURS,
  welcome: {
    id: 'welcome',
    autoStart: true,
    steps: [
      {
        targetId: 'title',
        title: 'Welcome',
        description: 'This tour starts by itself the first time.',
      },
      {
        targetId: 'help',
        title: 'Help',
        description: 'Replays the welcome tour, even after it was seen.',
      },
      {
        targetId: 'open-details',
        title: 'Another screen',
        description: 'Opens a second screen.',
      },
    ],
  },
  scroll: {
    id: 'scroll',
    steps: [
      {
        targetId: 'start-scroll',
        title: 'Auto-scroll',
        description: 'Next, the list scrolls to row 25.',
      },
      {
        targetId: 'row-25',
        title: 'Row 25',
        description: 'Scrolled into view, then measured.',
        position: 'top',
      },
    ],
  },
  cross: {
    id: 'cross',
    steps: [
      {
        targetId: 'start-cross',
        title: 'Across screens',
        description: 'Next opens the details screen.',
      },
      {
        targetId: 'details-card',
        title: 'On another screen',
        description: 'Shown once the screen has finished animating in.',
        beforeEnter: () => navigationRef.navigate('Details'),
      },
      {
        targetId: 'help',
        title: 'And back',
        description: 'Back on the first screen.',
        beforeEnter: () => navigationRef.goBack(),
      },
    ],
  },
  titleOnly: {
    id: 'titleOnly',
    steps: [
      {
        targetId: 'title',
        title: 'Which title?',
        description: 'Only the focused screen counts.',
      },
    ],
  },
  openDetails: {
    id: 'openDetails',
    kind: 'walkthrough',
    title: 'Open the details screen',
    keywords: ['details', 'second screen'],
    steps: [
      {
        title: "Let's open the details screen",
        description: 'It takes two taps.',
      },
      {
        targetId: 'open-details',
        title: 'Tap Open details',
        description: '',
        advanceOn: 'press',
      },
      {
        targetId: 'details-card',
        title: 'Here it is',
        description: 'This card is on the details screen.',
      },
      {
        title: 'All done!',
        description: 'You opened the details screen yourself.',
      },
    ],
  },
  popupDemo: {
    id: 'popupDemo',
    kind: 'walkthrough',
    title: 'Confirm something in a popup',
    steps: [
      {
        targetId: 'open-popup',
        title: 'Tap Open popup',
        description: '',
        advanceOn: 'press',
      },
      {
        targetId: 'popup-note',
        title: 'Type a note',
        description: 'This step is drawn inside the popup.',
        interactive: true,
      },
      {
        targetId: 'popup-confirm',
        title: 'Tap Confirm',
        description: '',
        advanceOn: 'press',
      },
      {
        title: 'All done!',
        description: 'The popup closed and the walkthrough followed.',
      },
    ],
  },
  enterprise: {
    id: 'enterprise',
    version: 1,
    steps: [
      {
        targetId: 'kpi-10',
        title: 'KPI card 10',
        description:
          'Off screen both ways: the row scrolled sideways, then the page scrolled down.',
        beforeEnter: () => navigationRef.navigate('Dashboard'),
      },
      {
        targetId: 'customer-150',
        title: 'Customer 150',
        description:
          'Not rendered when the step started: the list was scrolled to it first.',
        beforeEnter: () => navigationRef.navigate('Customers'),
        scrollToIndex: { list: 'customers', index: 149 },
        targetTimeoutMs: 6000,
      },
    ],
  },
  broken: {
    id: 'broken',
    steps: [
      {
        targetId: 'start-broken',
        title: 'Missing target',
        description: 'The next step points at nothing.',
      },
      { targetId: 'does-not-exist', title: 'Never shown', description: '' },
    ],
  },
};

/** A checklist: each item opens a tour and is ticked off when that tour is completed. */
const CHECKLISTS: Record<string, Checklist> = {
  ...SHOWCASE_CHECKLISTS,
  demos: {
    id: 'demos',
    title: 'Try the demos',
    items: [
      { id: 'welcome', title: 'Take the welcome tour', tourId: 'welcome' },
      { id: 'scroll', title: 'See auto-scroll', description: 'The list scrolls to row 25.', tourId: 'scroll' },
      { id: 'details', title: 'Open the details screen', tourId: 'openDetails' },
    ],
  },
};

/** In-memory storage. Real apps pass AsyncStorage or an MMKV wrapper. */
const memory: Record<string, string> = {};
const storage: StorageAdapter = {
  getItem: key => memory[key] ?? null,
  setItem: (key, value) => {
    memory[key] = value;
  },
};

const Button = ({
  label,
  onPress,
  testID,
}: {
  label: string;
  onPress: () => void;
  testID: string;
}) => (
  <Pressable
    testID={testID}
    onPress={onPress}
    style={({ pressed }) => [styles.button, pressed && styles.pressed]}
  >
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>
);

const Status = () => {
  const { status, activeTour, currentStepIndex } = useTour();
  return (
    <Text testID="status" style={styles.status}>
      {activeTour
        ? `"${activeTour.id}" · step ${currentStepIndex + 1} · ${status}`
        : 'No tour running'}
    </Text>
  );
};

const ROWS = Array.from({ length: 30 }, (_, i) => i + 1);
const KPIS = Array.from({ length: 12 }, (_, i) => i + 1);
const CUSTOMERS = Array.from({ length: 200 }, (_, i) => i + 1);

/** A popup (React Native Modal) whose content tours can highlight, thanks to TourOverlayHost. */
const DemoPopup = ({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) => (
  <Modal
    visible={visible}
    transparent
    animationType="fade"
    onRequestClose={onClose}
  >
    <TourOverlayHost>
      <View style={styles.popupBackdrop}>
        <View style={styles.popupCard}>
          <Text style={styles.title}>Popup</Text>
          <TourTarget name="popup-note">
            <TextInput
              testID="popup-note"
              placeholder="Note"
              style={styles.popupInput}
            />
          </TourTarget>
          <TourTarget name="popup-confirm">
            <Button testID="popup-confirm" label="Confirm" onPress={onClose} />
          </TourTarget>
        </View>
      </View>
    </TourOverlayHost>
  </Modal>
);

const HomeScreen = () => {
  const { startTour, resetAll } = useTour();
  const listRef = useRef<FlatList<number>>(null);
  const [popupVisible, setPopupVisible] = useState(false);

  const header = (
    <View style={styles.controls}>
      <Status />
      <View style={styles.row}>
        <TourTarget name="open-details">
          <Button
            testID="open-details"
            label="Open details"
            onPress={() => navigationRef.navigate('Details')}
          />
        </TourTarget>
        <TourTarget name="start-cross">
          <Button
            testID="start-cross"
            label="Cross-screen tour"
            onPress={() => startTour('cross', { force: true })}
          />
        </TourTarget>
      </View>
      <View style={styles.row}>
        <TourTarget name="start-scroll">
          <Button
            testID="start-scroll"
            label="Auto-scroll tour"
            onPress={() => startTour('scroll', { force: true })}
          />
        </TourTarget>
        <TourTarget name="start-broken">
          <Button
            testID="start-broken"
            label="Missing target"
            onPress={() => startTour('broken', { force: true })}
          />
        </TourTarget>
      </View>
      <View style={styles.row}>
        <Button testID="reset" label="Reset all tours" onPress={resetAll} />
        <Button
          testID="start-walkthrough"
          label="Walkthrough"
          onPress={() => startTour('openDetails', { force: true })}
        />
      </View>
      <View style={styles.row}>
        <TourTarget name="open-popup">
          <Button
            testID="open-popup"
            label="Open popup"
            onPress={() => setPopupVisible(true)}
          />
        </TourTarget>
        <Button
          testID="start-popup-walkthrough"
          label="Popup walkthrough"
          onPress={() => startTour('popupDemo', { force: true })}
        />
      </View>
      <View style={styles.row}>
        <Button
          testID="start-enterprise"
          label="Nested + long list tour"
          onPress={() => startTour('enterprise', { force: true })}
        />
      </View>
      <DemoPopup
        visible={popupVisible}
        onClose={() => setPopupVisible(false)}
      />
    </View>
  );

  return (
    <NavigationTourScope>
      <View style={styles.screen}>
        <View style={styles.header}>
          <TourTarget name="title">
            <Text style={styles.title}>Home</Text>
          </TourTarget>
          {/* A hotspot: a dot until the user opens its tip once. */}
          <TourHotspot
            id="help-replay"
            title="Replay any time"
            description="Tap Help to see the welcome tour again."
          >
            <TourTarget name="help">
              <Button
                testID="help"
                label="Help"
                onPress={() => startTour('welcome', { force: true })}
              />
            </TourTarget>
          </TourHotspot>
        </View>
        <TourChecklist id="demos" style={styles.checklist} />
        {/* A Smart Tip: an "i" that is always there. */}
        <View style={styles.tipRow}>
          <Text>Remark</Text>
          <TourSmartTip
            id="remark"
            title="Remark"
            description="Why your manager needs this request. Keep it short."
          />
        </View>
        <TourScrollable scrollRef={listRef}>
          <FlatList
            ref={listRef}
            data={ROWS}
            keyExtractor={item => String(item)}
            ListHeaderComponent={header}
            contentContainerStyle={styles.content}
            renderItem={({ item }) =>
              item === 25 ? (
                <TourTarget name="row-25">
                  <View style={[styles.rowCard, styles.highlightRow]}>
                    <Text>Row {item} (tour target)</Text>
                  </View>
                </TourTarget>
              ) : (
                <View style={styles.rowCard}>
                  <Text>Row {item}</Text>
                </View>
              )
            }
          />
        </TourScrollable>
      </View>
    </NavigationTourScope>
  );
};

const DetailsScreen = () => {
  const { startTour } = useTour();
  return (
    <NavigationTourScope>
      <View style={[styles.screen, styles.content]}>
        <View style={styles.header}>
          {/* Same name as Home's title: only the focused screen's one is used. */}
          <TourTarget name="title">
            <Text style={styles.title}>Details</Text>
          </TourTarget>
        </View>
        <Status />
        <TourTarget name="details-card">
          <View style={styles.card}>
            <Text>A card on the second screen.</Text>
          </View>
        </TourTarget>
        <Button
          testID="title-tour"
          label='Highlight "title"'
          onPress={() => startTour('titleOnly', { force: true })}
        />
      </View>
    </NavigationTourScope>
  );
};

/** A tall page with a horizontal row of KPI cards below the fold: both need scrolling. */
const DashboardScreen = () => {
  const kpiRef = useRef<FlatList<number>>(null);
  return (
    <NavigationTourScope>
      <TourScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
      >
        <Status />
        {Array.from({ length: 8 }, (_, i) => (
          <View key={i} style={styles.card}>
            <Text>Dashboard section {i + 1}</Text>
          </View>
        ))}
        <Text style={styles.title}>KPIs</Text>
        <TourScrollable scrollRef={kpiRef} horizontal>
          <FlatList
            ref={kpiRef}
            horizontal
            data={KPIS}
            keyExtractor={String}
            contentContainerStyle={styles.row}
            renderItem={({ item }) =>
              item === 10 ? (
                <TourTarget name="kpi-10">
                  <View style={[styles.kpi, styles.highlightRow]}>
                    <Text>KPI {item}</Text>
                  </View>
                </TourTarget>
              ) : (
                <View style={styles.kpi}>
                  <Text>KPI {item}</Text>
                </View>
              )
            }
          />
        </TourScrollable>
        <View style={styles.card}>
          <Text>Below the KPIs</Text>
        </View>
      </TourScrollView>
    </NavigationTourScope>
  );
};

/** 200 rows, no getItemLayout: row 150 isn't rendered until the list is scrolled to it. */
const CustomersScreen = () => {
  const listRef = useRef<FlatList<number>>(null);
  return (
    <NavigationTourScope>
      <View style={styles.screen}>
        <Status />
        <TourScrollable scrollRef={listRef} name="customers">
          <FlatList
            ref={listRef}
            data={CUSTOMERS}
            keyExtractor={String}
            contentContainerStyle={styles.content}
            onScrollToIndexFailed={scrollToIndexFailedHandler(listRef)}
            renderItem={({ item }) =>
              item === 150 ? (
                <TourTarget name="customer-150">
                  <View style={[styles.rowCard, styles.highlightRow]}>
                    <Text>Customer {item} (tour target)</Text>
                  </View>
                </TourTarget>
              ) : (
                <View
                  style={[styles.rowCard, item % 3 === 0 && styles.tallRow]}
                >
                  <Text>Customer {item}</Text>
                </View>
              )
            }
          />
        </TourScrollable>
      </View>
    </NavigationTourScope>
  );
};

/** Who is signed in: each user has their own seen tours. */
const UserContext = createContext<{
  userId: string;
  setUserId: (userId: string) => void;
}>({
  userId: 'A',
  setUserId: () => {},
});

const UserSwitch = () => {
  const { userId, setUserId } = useContext(UserContext);
  return (
    <View style={styles.userSwitch}>
      {['A', 'B'].map(id => (
        <Pressable
          key={id}
          testID={`user-${id}`}
          onPress={() => setUserId(id)}
          style={[styles.userButton, userId === id && styles.userButtonActive]}
        >
          <Text style={userId === id ? styles.buttonText : undefined}>
            User {id}
          </Text>
        </Pressable>
      ))}
    </View>
  );
};
const renderUserSwitch = () => <UserSwitch />;

const Showcase = () => (
  <ShowcaseScreen onOpenDemos={() => navigationRef.navigate('Home')} />
);

/** Analytics: an app would send these to its backend (see "Analytics" in the README). */
const COMMON_EVENT_FIELDS = [
  'type',
  'tourId',
  'runId',
  'eventId',
  'timestamp',
  'tourKind',
];
const logTourEvent = (event: TourEvent) => {
  const details = Object.fromEntries(
    Object.entries(event).filter(([key]) => !COMMON_EVENT_FIELDS.includes(key)),
  );
  console.log(
    `[tour event] ${event.type} ${event.tourId} run=${
      event.runId
    } ${JSON.stringify(details)}`,
  );
};

export default function App() {
  const [userId, setUserId] = useState('A');
  const user = useMemo(() => ({ userId, setUserId }), [userId]);
  return (
    <UserContext.Provider value={user}>
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" />
        <TourProvider
          tours={TOURS}
          storageAdapter={storage}
          userId={userId}
          checklists={CHECKLISTS}
          missingTargetTimeoutMs={2000}
          onEvent={logTourEvent}
        >
          <NavigationContainer ref={navigationRef}>
            <Stack.Navigator screenOptions={{ headerRight: renderUserSwitch }}>
              <Stack.Screen
                name="Showcase"
                component={Showcase}
                options={{ headerShown: false }}
              />
              <Stack.Screen name="Home" component={HomeScreen} />
              <Stack.Screen name="Details" component={DetailsScreen} />
              <Stack.Screen name="Dashboard" component={DashboardScreen} />
              <Stack.Screen name="Customers" component={CustomersScreen} />
            </Stack.Navigator>
          </NavigationContainer>
        </TourProvider>
      </SafeAreaProvider>
    </UserContext.Provider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f5f7' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  title: { fontSize: 22, fontWeight: '700', color: '#1b1f24' },
  status: { paddingBottom: 4, color: '#57606a' },
  checklist: { marginHorizontal: 16, marginBottom: 8 },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  controls: { gap: 12, paddingBottom: 12 },
  content: { padding: 16, gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  button: {
    backgroundColor: '#0a66c2',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  pressed: { opacity: 0.7 },
  buttonText: { color: '#fff', fontWeight: '600' },
  card: { backgroundColor: '#fff', padding: 24, borderRadius: 10 },
  rowCard: { backgroundColor: '#e7e9ec', padding: 20, borderRadius: 10 },
  highlightRow: {
    borderWidth: 2,
    borderColor: '#0a66c2',
    backgroundColor: '#fff',
  },
  tallRow: { paddingVertical: 36 },
  kpi: {
    backgroundColor: '#fff',
    width: 140,
    height: 90,
    borderRadius: 10,
    padding: 12,
  },
  userSwitch: { flexDirection: 'row', gap: 6 },
  userButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#e7e9ec',
  },
  userButtonActive: { backgroundColor: '#0a66c2' },
  popupBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  popupCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    width: 300,
    gap: 12,
  },
  popupInput: {
    borderWidth: 1,
    borderColor: '#ccd',
    borderRadius: 8,
    padding: 10,
  },
});
