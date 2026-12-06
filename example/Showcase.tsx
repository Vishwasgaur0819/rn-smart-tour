/**
 * Showcase: a small field-sales app with everything rn-smart-tour adds, using only
 * the library's built-in UI (tooltip card, hotspot dot, Smart Tip, checklist):
 *
 * - a tour that starts by itself the first time and scrolls to a section below the fold,
 * - a "new" hotspot on Insights, and a Smart Tip next to "Today's target",
 * - a "Getting started" checklist whose items open a tour or a walkthrough and tick
 *   themselves off.
 *
 * The README's GIFs are recorded from this screen.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  TourChecklist,
  TourHotspot,
  TourScrollView,
  TourSmartTip,
  TourTarget,
  useTour,
} from 'rn-smart-tour';
import type { Checklist, Tour } from 'rn-smart-tour';
import { NavigationTourScope } from 'rn-smart-tour/react-navigation';

export const SHOWCASE_EVENTS = { visitAdded: 'visitAdded' } as const;

export const SHOWCASE_TOURS: Record<string, Tour> = {
  showcaseIntro: {
    id: 'showcaseIntro',
    autoStart: true,
    priority: 10,
    steps: [
      {
        targetId: 'sc-stats',
        title: 'Your day at a glance',
        description:
          'Visits, orders and calls so far today. Tap a card for the details.',
      },
      {
        targetId: 'sc-visits',
        title: "Today's visits",
        description: 'Everyone you plan to meet today, in order.',
      },
      {
        targetId: 'sc-summary',
        title: 'Weekly summary',
        description: 'Below the fold: the tour scrolled down to it for you.',
        position: 'top',
      },
      {
        targetId: 'sc-add',
        title: 'Add a visit',
        description: 'Plan another visit any time, right from here.',
      },
    ],
  },
  scAddVisit: {
    id: 'scAddVisit',
    kind: 'walkthrough',
    title: 'Add your first visit',
    steps: [
      {
        targetId: 'sc-add',
        title: 'Tap Add visit',
        description: '',
        advanceOn: 'press',
      },
      {
        targetId: 'sc-new-visit',
        title: 'Your new visit',
        description: 'Added to today, and ticked off in Getting started.',
      },
    ],
  },
  scInsights: {
    id: 'scInsights',
    steps: [
      {
        targetId: 'sc-insights',
        title: 'Insights',
        description: 'Trends for your territory, updated every morning.',
      },
    ],
  },
};

export const SHOWCASE_CHECKLISTS: Record<string, Checklist> = {
  scStart: {
    id: 'scStart',
    title: 'Getting started',
    items: [
      { id: 'tour', title: 'Take the quick tour', tourId: 'showcaseIntro' },
      {
        id: 'visit',
        title: 'Add your first visit',
        tourId: 'scAddVisit',
        completeOnEvent: SHOWCASE_EVENTS.visitAdded,
      },
      { id: 'insights', title: 'Look at Insights', tourId: 'scInsights' },
    ],
  },
};

const STATS = [
  { label: 'Visits', value: '6/8' },
  { label: 'Orders', value: '₹42k' },
  { label: 'Calls', value: '12' },
];

const VISITS = [
  { name: 'Dr. Anita Rao', area: 'Andheri West', time: '9:30', done: true },
  { name: 'City Care Pharmacy', area: 'Bandra', time: '10:15', done: true },
  { name: 'Dr. Vikram Shah', area: 'Juhu', time: '11:00', done: false },
  { name: 'Wellness Clinic', area: 'Santacruz', time: '12:30', done: false },
  { name: 'Dr. Meera Iyer', area: 'Khar', time: '2:00', done: false },
  { name: 'Apollo Medicals', area: 'Vile Parle', time: '3:15', done: false },
];

const VisitRow = ({
  name,
  area,
  time,
  done,
}: {
  name: string;
  area: string;
  time: string;
  done: boolean;
}) => (
  <View style={styles.visit}>
    <Text style={styles.visitTime}>{time}</Text>
    <View style={styles.visitText}>
      <Text style={styles.visitName}>{name}</Text>
      <Text style={styles.muted}>{area}</Text>
    </View>
    <View style={[styles.pill, done ? styles.pillDone : styles.pillPlanned]}>
      <Text style={[styles.pillText, done && styles.pillTextDone]}>
        {done ? 'Done' : 'Planned'}
      </Text>
    </View>
  </View>
);

export const ShowcaseScreen = ({
  onOpenDemos,
}: {
  onOpenDemos: () => void;
}) => {
  const insets = useSafeAreaInsets();
  const { emit } = useTour();
  const [added, setAdded] = useState(false);

  const addVisit = () => {
    setAdded(true);
    emit(SHOWCASE_EVENTS.visitAdded);
  };

  return (
    <NavigationTourScope>
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <View>
            <Text style={styles.muted}>Tuesday, 2 December</Text>
            <Text style={styles.hello}>Good morning, Priya</Text>
          </View>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>P</Text>
          </View>
        </View>

        <TourScrollView contentContainerStyle={styles.content}>
          <View style={styles.labelRow}>
            <Text style={styles.label}>Today's target</Text>
            <TourSmartTip
              id="target"
              title="Today's target"
              description="Set by your manager each morning from your monthly plan."
            />
          </View>
          <TourTarget name="sc-stats" style={styles.stats}>
            {STATS.map(stat => (
              <View key={stat.label} style={styles.stat}>
                <Text style={styles.statValue}>{stat.value}</Text>
                <Text style={styles.muted}>{stat.label}</Text>
              </View>
            ))}
          </TourTarget>

          <TourChecklist id="scStart" style={styles.checklist} />

          <View style={styles.sectionHeader}>
            <Text style={styles.section}>Today's visits</Text>
            <View style={styles.actions}>
              <TourHotspot
                id="insights"
                title="New: Insights"
                description="Trends for your territory, updated every morning."
              >
                <TourTarget name="sc-insights">
                  <View style={styles.chip}>
                    <Text style={styles.chipText}>Insights</Text>
                  </View>
                </TourTarget>
              </TourHotspot>
              <TourTarget name="sc-add">
                <Pressable
                  onPress={addVisit}
                  style={({ pressed }) => [
                    styles.addButton,
                    pressed && styles.pressed,
                  ]}
                  testID="sc-add"
                >
                  <Text style={styles.addText}>+ Add visit</Text>
                </Pressable>
              </TourTarget>
            </View>
          </View>

          <TourTarget name="sc-visits" style={styles.visits}>
            {VISITS.map(visit => (
              <VisitRow key={visit.name} {...visit} />
            ))}
          </TourTarget>
          {added ? (
            <TourTarget name="sc-new-visit">
              <VisitRow
                name="Dr. Kavya Nair"
                area="Powai"
                time="4:30"
                done={false}
              />
            </TourTarget>
          ) : null}

          <TourTarget name="sc-summary" style={styles.summary}>
            <Text style={styles.section}>Weekly summary</Text>
            <View style={styles.bars}>
              {[0.5, 0.8, 0.65, 0.9, 0.7].map((h, i) => (
                <View key={i} style={styles.barCol}>
                  <View style={[styles.bar, { height: 70 * h }]} />
                  <Text style={styles.muted}>
                    {['M', 'T', 'W', 'T', 'F'][i]}
                  </Text>
                </View>
              ))}
            </View>
          </TourTarget>

          <Pressable
            onPress={onOpenDemos}
            style={styles.demosLink}
            testID="open-demos"
          >
            <Text style={styles.link}>
              More demos (cross-screen, popups, long lists) ›
            </Text>
          </Pressable>
        </TourScrollView>
      </View>
    </NavigationTourScope>
  );
};

const BRAND = '#4f46e5';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f6f7fb' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  hello: { fontSize: 22, fontWeight: '700', color: '#111827', marginTop: 2 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  content: { paddingHorizontal: 20, paddingBottom: 40, gap: 14 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontSize: 13, fontWeight: '600', color: '#4b5563' },
  stats: { flexDirection: 'row', gap: 10 },
  stat: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  statValue: { fontSize: 20, fontWeight: '700', color: '#111827' },
  checklist: { borderRadius: 14 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  section: { fontSize: 17, fontWeight: '700', color: '#111827' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chip: {
    borderWidth: 1,
    borderColor: '#c7d2fe',
    backgroundColor: '#eef2ff',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: { color: BRAND, fontWeight: '600', fontSize: 13 },
  addButton: {
    backgroundColor: BRAND,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  addText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  pressed: { opacity: 0.75 },
  visits: { gap: 8 },
  visit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
  },
  visitTime: { width: 44, fontWeight: '700', color: '#374151' },
  visitText: { flex: 1 },
  visitName: { fontWeight: '600', color: '#111827' },
  muted: { color: '#6b7280', fontSize: 12 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillDone: { backgroundColor: '#dcfce7' },
  pillPlanned: { backgroundColor: '#f3f4f6' },
  pillText: { fontSize: 12, fontWeight: '600', color: '#4b5563' },
  pillTextDone: { color: '#15803d' },
  summary: { backgroundColor: '#fff', borderRadius: 14, padding: 16, gap: 12 },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
  },
  barCol: { alignItems: 'center', gap: 6 },
  bar: { width: 22, borderRadius: 6, backgroundColor: '#a5b4fc' },
  demosLink: { alignItems: 'center', paddingVertical: 12 },
  link: { color: BRAND, fontWeight: '600' },
});
