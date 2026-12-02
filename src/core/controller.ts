import { TourEngine } from './TourEngine';
import type { TourEngineState } from './TourEngine';
import type { Checklist, StartTourOptions, StorageAdapter, Tour, TourContext, TourEvent } from '../types';

/** Tour actions and state, usable outside React (deep links, push notification handlers, …). */
export interface TourController {
  startTour: (tourId: string, options?: StartTourOptions) => void;
  stopTour: (markAsSeen?: boolean) => void;
  nextStep: () => void;
  prevStep: () => void;
  resetTour: (tourId: string) => void;
  resetAll: () => void;
  /** Report that something happened, for steps with `advanceOn: { event }`. */
  emit: (event: string) => void;
  pauseTour: () => void;
  resumeTour: () => void;
  /** Ticks a checklist item off (e.g. the app knows the user did the task). */
  completeChecklistItem: (checklistId: string, itemId: string) => void;
  /** Hides a checklist for this user. */
  dismissChecklist: (checklistId: string) => void;
  /** Clears a checklist's progress and shows it again. */
  resetChecklist: (checklistId: string) => void;
  /** Switch whose seen tours are used, e.g. on sign-in and sign-out. Ends a running tour unseen. */
  setUserId: (userId: string | null) => void;
  getState: () => TourEngineState;
  subscribe: (listener: () => void) => () => void;
}

export interface TourControllerOptions {
  tours: Record<string, Tour>;
  /** Persists seen tours (AsyncStorage, MMKV, …). Read when the TourProvider mounts. */
  storageAdapter?: StorageAdapter;
  /**
   * Whose seen tours to load and save, so each user on a shared device gets their
   * own. Leave out (or null) for one set per device. Change it with `setUserId`.
   */
  userId?: string | null;
  missingTargetTimeoutMs?: number;
  /** See `TourProvider`'s `maxAutoStartsPerSession`. */
  maxAutoStartsPerSession?: number;
  /** See `TourProvider`'s `autoStartCooldownMs`. */
  autoStartCooldownMs?: number;
  /** Checklists, keyed by id. */
  checklists?: Record<string, Checklist>;
  context?: TourContext;
  onStartBlocked?: (tour: Tour, reason: string) => void;
  /** Analytics: called for everything that happens in a tour (see `TourEvent`). */
  onEvent?: (event: TourEvent) => void;
}

/**
 * Creates a controller to pass to `<TourProvider controller={…}>`, so tours can
 * also be started from outside React:
 *
 * ```ts
 * export const tours = createTourController({ tours: TOURS, storageAdapter });
 * // in a notification handler:
 * tours.startTour('new-feature', { force: true });
 * ```
 */
export function createTourController({
  tours,
  storageAdapter,
  userId,
  missingTargetTimeoutMs,
  maxAutoStartsPerSession,
  autoStartCooldownMs,
  checklists,
  context,
  onStartBlocked,
  onEvent,
}: TourControllerOptions): TourController {
  return new TourEngine({
    tours,
    storage: storageAdapter,
    userId,
    missingTargetTimeoutMs,
    maxAutoStartsPerSession,
    autoStartCooldownMs,
    checklists,
    context,
    onStartBlocked,
    onEvent,
  });
}

export const isTourEngine = (controller: TourController): controller is TourEngine =>
  controller instanceof TourEngine;
