import React, { useCallback, useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { checklistDismissedKey, checklistItemKey } from '../core/TourEngine';
import type { TourEngineState } from '../core/TourEngine';
import type { Checklist, ChecklistItemState, StartTourOptions } from '../types';
import { useTourEngine, useTourState } from './hooks';

export interface ChecklistState {
  checklist: Checklist | null;
  /** The items whose `when` passes, each with whether it's done. */
  items: ChecklistItemState[];
  done: number;
  total: number;
  /** Every item is done. */
  isComplete: boolean;
  /** The user hid it. */
  dismissed: boolean;
  /** The user's progress has loaded (render nothing before, to avoid a flash of unticked items). */
  ready: boolean;
  /** Starts the item's walkthrough (even if seen before). */
  startItem: (itemId: string, options?: StartTourOptions) => void;
  /** Ticks an item off (e.g. the app knows the user did it). */
  completeItem: (itemId: string) => void;
  /** Hides the checklist for this user. */
  dismiss: () => void;
  /** Clears the progress and shows it again. */
  reset: () => void;
}

/**
 * A checklist's items with their progress, for drawing your own card. Re-renders only
 * when this checklist's progress changes (not on every step of a running tour).
 *
 * ```tsx
 * const { items, done, total, dismissed, startItem } = useChecklist('gettingStarted');
 * ```
 */
export function useChecklist(id: string): ChecklistState {
  const engine = useTourEngine();
  // A compact signature of what matters, so unrelated state changes don't re-render.
  const selectSignature = useCallback(
    (state: TourEngineState) => {
      const itemIds = engine.getChecklistItems(id).map(item => item.id);
      const done = itemIds.map(itemId => (state.seen[checklistItemKey(id, itemId)] ? '1' : '0')).join('');
      return `${state.storageReady ? 1 : 0}|${state.seen[checklistDismissedKey(id)] ? 1 : 0}|${
        state.contextRevision
      }|${itemIds.join(',')}|${done}`;
    },
    [engine, id],
  );
  const signature = useTourState(selectSignature, Object.is);

  return useMemo(() => {
    const checklist = engine.getChecklist(id);
    const state = engine.getState();
    const items = engine
      .getChecklistItems(id)
      .map(item => ({ ...item, done: !!state.seen[checklistItemKey(id, item.id)] }));
    const done = items.filter(item => item.done).length;
    return {
      checklist,
      items,
      done,
      total: items.length,
      isComplete: items.length > 0 && done === items.length,
      dismissed: !!state.seen[checklistDismissedKey(id)],
      ready: state.storageReady,
      startItem: (itemId: string, options: StartTourOptions = { force: true }) => {
        const tourId = checklist?.items.find(item => item.id === itemId)?.tourId;
        if (tourId) engine.startTour(tourId, options);
      },
      completeItem: (itemId: string) => engine.completeChecklistItem(id, itemId),
      dismiss: () => engine.dismissChecklist(id),
      reset: () => engine.resetChecklist(id),
    };
    // `signature` changes exactly when the result does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, id, signature]);
}

export interface TourChecklistProps {
  id: string;
  /** Overrides the checklist's own title. */
  title?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A basic checklist card: title, "2 of 4 done", the items (tap one to start its
 * walkthrough) and Hide. Draw your own with `useChecklist` to match your design.
 * Renders nothing once the user hid it, or before their progress has loaded.
 */
export const TourChecklist: React.FC<TourChecklistProps> = ({ id, title, style, testID }) => {
  const { checklist, items, done, total, isComplete, dismissed, ready, startItem, dismiss } =
    useChecklist(id);
  if (!checklist || !ready || dismissed || total === 0) return null;

  return (
    <View style={[styles.card, style]} testID={testID ?? `rn-smart-tour-checklist-${id}`}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          {title ?? checklist.title ?? 'Getting started'}
        </Text>
        <TouchableOpacity onPress={dismiss} accessibilityRole="button" accessibilityLabel="Hide checklist">
          <Text style={styles.hide}>Hide</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.progress} accessibilityLabel={`${done} of ${total} done`}>
        {isComplete ? 'All done' : `${done} of ${total} done`}
      </Text>
      <View style={styles.bar}>
        <View style={[styles.barFill, { width: `${(done / total) * 100}%` }]} />
      </View>
      {items.map(item => (
        <TouchableOpacity
          key={item.id}
          testID={`rn-smart-tour-checklist-item-${item.id}`}
          disabled={!item.tourId}
          onPress={() => startItem(item.id)}
          accessibilityRole="button"
          accessibilityState={{ checked: item.done, disabled: !item.tourId }}
          style={styles.item}>
          <View style={[styles.check, item.done && styles.checkDone]}>
            {item.done ? <Text style={styles.checkMark}>✓</Text> : null}
          </View>
          <View style={styles.itemText}>
            <Text style={[styles.itemTitle, item.done && styles.itemTitleDone]}>{item.title}</Text>
            {item.description ? <Text style={styles.itemDescription}>{item.description}</Text> : null}
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 16,
    gap: 8,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#1b1f24' },
  hide: { color: '#2563EB', fontWeight: '600' },
  progress: { color: '#57606a' },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#e7e9ec', overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: '#2563EB' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#c3c8cf',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDone: { backgroundColor: '#16a34a', borderColor: '#16a34a' },
  checkMark: { color: 'white', fontWeight: '700', fontSize: 12 },
  itemText: { flex: 1 },
  itemTitle: { color: '#1b1f24', fontWeight: '600' },
  itemTitleDone: { color: '#57606a', textDecorationLine: 'line-through' },
  itemDescription: { color: '#57606a', fontSize: 12 },
});
