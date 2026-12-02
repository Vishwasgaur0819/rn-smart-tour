/**
 * How much of a scroll container's edges is covered by something the app draws over it
 * (pt), e.g. a fixed bottom bar laid over the end of a list. Tours treat that part as
 * hidden: highlights stop at it and targets are scrolled into the uncovered area.
 */
export interface VisibleInsets {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

export interface TargetMeasurement {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** App state that tours can check (`canStart`, step `when`), e.g. `{ isOnline, hasDraftMtp }`. */
export type TourContext = Record<string, unknown>;

/**
 * How a step moves on:
 * - `'next'` (default): the user taps Next on the card.
 * - `'press'`: the user taps the highlighted element itself (it stays tappable);
 *   the step moves on when they do. Use for "Tap Apply Leave" style steps.
 * - `{ event }`: the app reports that something happened with `emit(event)`,
 *   e.g. a leave type was chosen.
 */
export type StepAdvance = 'next' | 'press' | { event: string };

export interface TourStep {
  /** Matches a `TourTarget` name. Leave out for a card in the middle of the screen (intro, finish). */
  targetId?: string;
  title: string;
  description: string;
  position?: 'top' | 'bottom' | 'left' | 'right';
  /** Default: 'next'. */
  advanceOn?: StepAdvance;
  /**
   * Keep the highlighted element usable during the step (e.g. a form field the user
   * fills in), while the step still moves on with Next (or its `advanceOn` event).
   * Implied by `advanceOn: 'press'`.
   */
  interactive?: boolean;
  /** Show the step only when this returns true (checked as the step is reached). */
  when?: (context: TourContext) => boolean;
  /**
   * Runs before the step looks for its target, e.g. to navigate to the screen
   * that contains it. The step waits for a returned promise.
   */
  beforeEnter?: () => void | Promise<void>;
  /**
   * What to do if the target is not on screen within the timeout:
   * - 'end' (default for tours) ends the tour without marking it seen;
   * - 'skip' moves on to the next step;
   * - 'pause' (default for walkthroughs) hides the tour and offers to resume it.
   */
  onMissingTarget?: 'end' | 'skip' | 'pause';
  /** Overrides the provider's `missingTargetTimeoutMs` for this step. */
  targetTimeoutMs?: number;
  /**
   * The target is an item of a long list that only renders what is near the screen
   * (FlatList, SectionList, FlashList…). If the target isn't rendered when the step
   * starts, the list wrapped in `<TourScrollable name={list}>` is scrolled to `index`
   * (once per step) so the item renders, and the step then finds it as usual.
   */
  scrollToIndex?: { list: string; index: number };
}

export interface Tour {
  id: string;
  steps: TourStep[];
  /** Start automatically, once, the first time the first step with a target is on screen. */
  autoStart?: boolean;
  /**
   * When several tours could start by themselves at the same time, the highest priority
   * starts first (only one starts at a time). Default: 0; equal priorities keep the order
   * of `tours`.
   */
  priority?: number;
  /**
   * Content version, a whole number from 1. Raise it when you change a tour enough
   * that users should see it again: a tour counts as seen only if the version the
   * user saw is at least this one. Leaving it out is the same as 1, so adding
   * `version: 1` to an existing tour doesn't show it again; `version: 2` does.
   */
  version?: number;
  /**
   * - `'tour'` (default): introduces a screen or feature.
   * - `'walkthrough'`: guides the user through a task ("Apply for leave"), usually
   *   started from a help list. Missing targets pause it instead of ending it, and
   *   the built-in card says "Exit" instead of "Skip".
   */
  kind?: 'tour' | 'walkthrough';
  /** For help lists (`useTourCatalog`), e.g. "Apply for leave". */
  title?: string;
  description?: string;
  /** Extra words that should find this tour in a help search, e.g. ['holiday', 'sick']. */
  keywords?: string[];
  /**
   * Checked before starting. Return true to start, or a message explaining why not
   * (e.g. 'Connect to the internet first'); the provider's `onStartBlocked` receives it.
   */
  canStart?: (context: TourContext) => boolean | string;
}

/** One task of a checklist, e.g. "Apply for leave". */
export interface ChecklistItem {
  id: string;
  title: string;
  description?: string;
  /** The walkthrough (or tour) that shows how; completing it ticks the item off. */
  tourId?: string;
  /**
   * An app event (`emit`) that ticks the item off, e.g. `'leaveSubmitted'` when the user
   * did the task themselves.
   */
  completeOnEvent?: string;
  /**
   * Whether completing `tourId` ticks the item off. Default true; set false when only
   * the real task (`completeOnEvent`, `completeChecklistItem`) should count.
   */
  completeOnTour?: boolean;
  /** Show the item only when this returns true (e.g. managers only). */
  when?: (context: TourContext) => boolean;
}

/** A list of tasks with progress, e.g. a new joiner's "Getting started". */
export interface Checklist {
  id: string;
  title?: string;
  items: ChecklistItem[];
}

/** A checklist item with whether it's done, as `useChecklist` returns it. */
export interface ChecklistItemState extends ChecklistItem {
  done: boolean;
}

export interface StorageAdapter {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
}

export interface StartTourOptions {
  /** Start the tour even if it has already been seen (e.g. from a "Help" button). */
  force?: boolean;
}

/** What a custom tooltip card (`renderTooltip`) receives. */
export interface TourTooltipProps {
  tour: Tour;
  step: TourStep;
  /** 0-based position of `step` among the steps shown (steps whose `when` is false don't count). */
  stepIndex: number;
  stepCount: number;
  isFirstStep: boolean;
  isLastStep: boolean;
  /**
   * Going back would work: there is a previous step and its element (if it has one)
   * is available now. False e.g. when the previous step is on another screen or in a
   * closed drawer — `prev` would then leave the user waiting. Show Back only when true.
   */
  canGoBack: boolean;
  /**
   * The step moves on by itself (the user taps the highlighted element, or the app
   * reports an event): don't show a Next button, tell the user what to do instead.
   */
  isActionStep: boolean;
  /** The highlighted element can be used during the step (e.g. a field to fill in). */
  isInteractive: boolean;
  /** The step has no target and is drawn in the middle of the screen. */
  isCentered: boolean;
  /** Next step, or finish (and mark seen) on the last one. */
  next: () => void;
  /** Previous step. */
  prev: () => void;
  /** End the tour and mark it seen. */
  skip: () => void;
}

/**
 * - `idle`: no tour running.
 * - `waiting`: a step is active but its target is not measured yet (or not on screen).
 * - `active`: the current step is shown.
 * - `paused`: the tour is on hold (its target went away); `resumeTour` continues it.
 */
export type TourStatus = 'idle' | 'waiting' | 'active' | 'paused';

/** A tour as listed by `useTourCatalog`. */
export interface TourCatalogEntry {
  id: string;
  title: string;
  description?: string;
  kind: 'tour' | 'walkthrough';
}

/** Why a tour ended without being completed. */
export type TourExitReason =
  /** Skip / Exit on the card, or ✕ on the resume chip. */
  | 'user'
  /** The Android back button. */
  | 'back_button'
  /** The app called `stopTour`. */
  | 'app'
  /** A step's element wasn't found in time (`onMissingTarget: 'end'`). */
  | 'target_missing'
  /** Another tour was started while this one was running. */
  | 'replaced'
  /** The tour was removed from `tours`. */
  | 'removed';

/**
 * Something that happened in a tour, for analytics (`onEvent`). Events of one
 * run of a tour share a `runId`, so a backend can build funnels: started →
 * step_shown (each step) → completed or exited (and where).
 */
export type TourEvent = {
  /**
   * Unique to this event. Use it to drop duplicates on the backend when a batch of
   * events is uploaded again after a failed or timed-out request.
   */
  eventId: string;
  /** Same for every event of one run of a tour (start to end), or of one opening of a tip. */
  runId: string;
  /** The tour's id, or for `tip_*` events the hotspot's / Smart Tip's id. */
  tourId: string;
  /** `'hotspot'` / `'smartTip'` for `tip_*` events, `'checklist'` for `checklist_*` events. */
  tourKind: 'tour' | 'walkthrough' | TipKind | 'checklist';
  /** When it happened (ms since epoch). */
  timestamp: number;
} & (
  | {
      type: 'tour_started';
      /** Started on its own (`autoStart`) or by the app (`startTour`). */
      trigger: 'auto' | 'manual';
      /** Number of steps shown in this run (steps whose `when` is false don't count). */
      stepCount: number;
    }
  | {
      type: 'step_shown';
      /** Index in `tour.steps`. */
      stepIndex: number;
      /** 1-based position among the steps shown, out of `stepCount`. */
      stepNumber: number;
      stepCount: number;
      /** Absent for a centred step. */
      targetId?: string;
    }
  | {
      type: 'tour_completed';
      /** From start to end of the run. */
      durationMs: number;
    }
  | {
      type: 'tour_exited';
      reason: TourExitReason;
      /** The step the user was on. */
      stepIndex: number;
      durationMs: number;
    }
  | {
      /** `startTour` was refused by the tour's `canStart`. */
      type: 'tour_blocked';
      reason: string;
    }
  | {
      type: 'tour_paused';
      /** `pauseTour` was called, or the step's element went missing (`onMissingTarget: 'pause'`). */
      reason: 'app' | 'target_missing';
      stepIndex: number;
    }
  | {
      type: 'tour_resumed';
      /** The step it continues from. */
      stepIndex: number;
    }
  | {
      /** A step's element wasn't found in time; `outcome` is what the tour did about it. */
      type: 'target_missing';
      stepIndex: number;
      targetId: string;
      outcome: 'skip' | 'pause' | 'end';
    }
  | {
      /** A hotspot or Smart Tip was tapped and its tip shown. */
      type: 'tip_opened';
    }
  | {
      /** A checklist item was ticked off (`tourId` is the checklist's id). */
      type: 'checklist_item_completed';
      itemId: string;
      /** Its walkthrough was completed, the app reported its event, or the app called `completeChecklistItem`. */
      trigger: 'tour' | 'event' | 'app';
      /** Items done (of `total`) after this one. */
      done: number;
      total: number;
    }
  | {
      /** Every item of a checklist is done. */
      type: 'checklist_completed';
      total: number;
    }
  | {
      /** The user hid a checklist. */
      type: 'checklist_dismissed';
      done: number;
      total: number;
    }
  | {
      /** A tip was closed. A hotspot's tip closed with `'got_it'` or `'outside'` marks it seen. */
      type: 'tip_closed';
      reason: TipCloseReason;
      durationMs: number;
    }
);

/** A hotspot (a pulsing dot on an element, shown until opened) or a Smart Tip (an "i" next to a field, always there). */
export type TipKind = 'hotspot' | 'smartTip';

/**
 * Why a tip closed: Got it, a tap outside it, a tour that started, the app
 * (`closeTip`), or its element going away.
 */
export type TipCloseReason = 'got_it' | 'outside' | 'tour' | 'app' | 'target_gone';

/** What a custom tip card (`renderTip`) receives. */
export interface TourTipProps {
  id: string;
  kind: TipKind;
  title: string;
  description: string;
  /** Close the tip ("Got it"). A hotspot is then marked seen. */
  close: () => void;
}

export type TourEventType = TourEvent['type'];

export interface TourApi {
  startTour: (tourId: string, options?: StartTourOptions) => void;
  stopTour: (markAsSeen?: boolean) => void;
  nextStep: () => void;
  prevStep: () => void;
  /** Mark a tour as unseen so it can be shown (and auto-started) again. */
  resetTour: (tourId: string) => void;
  /** Mark every tour as unseen. */
  resetAll: () => void;
  /** Report that something happened, for steps with `advanceOn: { event }`. */
  emit: (event: string) => void;
  /** Put the running tour on hold (e.g. while the app shows something unrelated). */
  pauseTour: () => void;
  /** Continue a paused tour from the latest step whose target is on screen. */
  resumeTour: () => void;
  /**
   * Switch whose seen tours are used (sign-in, sign-out, another user on the same
   * device). Ends a running tour without marking it seen. See `TourProvider`'s `userId`.
   */
  setUserId: (userId: string | null) => void;
  status: TourStatus;
  activeTour: Tour | null;
  currentStepIndex: number;
  seenTours: Record<string, boolean>;
}

/** @deprecated Use `TourApi` (returned by `useTour`). */
export interface DapContextType extends TourApi {
  /** @deprecated Wrap the element in `TourTarget` instead. */
  registerTarget: (id: string, measurement: TargetMeasurement, ref?: any) => void;
  /** @deprecated Wrap the element in `TourTarget` instead. */
  unregisterTarget: (id: string) => void;
  /** @deprecated Only contains the measurement of the step currently shown. */
  targets: Record<string, TargetMeasurement>;
  /** @deprecated Targets are scrolled into view automatically. This does nothing. */
  requestScroll: (targetId: string) => void;
  /** @deprecated Internal; does nothing. */
  _registerScrollRef: (ref: any) => void;
  /** @deprecated Internal; does nothing. */
  _unregisterScrollRef: (ref: any) => void;
}
