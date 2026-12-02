import type {
  Checklist,
  ChecklistItem,
  StartTourOptions,
  StorageAdapter,
  TargetMeasurement as Rect,
  Tour,
  TourContext,
  TourEvent,
  TourExitReason,
  TipCloseReason,
  TipKind,
  TourStep,
  VisibleInsets,
} from '../types';
import { createStore } from './store';
import type { Store } from './store';
import {
  delay,
  intersect,
  isSameRect,
  measureInWindow,
  measureStable,
  measureViewport,
  nextFrame,
  scrollIntoView,
  windowRect,
} from './measure';

/** A `TourScope`: its targets only count while it (and every parent scope) is ready. */
export interface ScopeHandle {
  ready: boolean;
  parent: ScopeHandle | null;
}

/** A scroll container registered with `TourScrollable`, used to scroll targets into view. */
export interface ScrollableHandle {
  ref: { current: any };
  horizontal: boolean;
  /** The scroll container this one sits in (e.g. a vertical page around a horizontal row). */
  parent?: ScrollableHandle | null;
  /** The `TourScope` it is in: a list on a screen in the background is never scrolled. */
  scope?: ScopeHandle | null;
  /** Parts of its edges the app covers (e.g. a bottom bar over the list's end). */
  insets?: VisibleInsets;
}

/** A `TourOverlayHost` (e.g. inside an app popup): steps on its targets are drawn there. */
export interface HostHandle {
  id: string;
}

export interface TargetHandle {
  ref: { current: any };
  scope: ScopeHandle | null;
  scrollable: ScrollableHandle | null;
  /** The nearest `TourOverlayHost`; null/undefined: drawn by the provider's root overlay. */
  host?: HostHandle | null;
}

/**
 * The step currently drawn by the overlay, with the window-relative rect of the part
 * of its target the user can see — clipped to the window and to its scroll containers
 * (null for a step without a target, drawn in the middle of the screen).
 */
export interface PresentedStep {
  tourId: string;
  stepIndex: number;
  rect: Rect | null;
  /** The `TourOverlayHost` that draws this step (its target is inside it), or null for the root overlay. */
  hostId: string | null;
}

/** The tip currently shown (a hotspot's or Smart Tip's card), anchored to `rect`. */
export interface PresentedTip {
  id: string;
  kind: TipKind;
  title: string;
  description: string;
  /** The visible part of the element it belongs to (window coordinates). */
  rect: Rect;
  /** The `TourOverlayHost` that draws it (its element is inside it), or null for the root overlay. */
  hostId: string | null;
}

/** What a hotspot / Smart Tip passes to `openTip`. */
export interface TipSpec {
  id: string;
  kind: TipKind;
  title: string;
  description: string;
  /** Hotspots: raise to show a hotspot again to users who opened an older one. Default 1. */
  version?: number;
}

/** Where a checklist item's "done" is kept, next to the seen tours. */
export const checklistItemKey = (checklistId: string, itemId: string) =>
  `checklist:${checklistId}:item:${itemId}`;
/** Where "the user hid this checklist" is kept. */
export const checklistDismissedKey = (checklistId: string) => `checklist:${checklistId}:dismissed`;

/** Where a hotspot's "seen" is kept, next to the seen tours (a new `version` is a new key). */
export const hotspotSeenKey = (id: string, version = 1) => `hotspot:${id}@${version}`;

export interface TourEngineState {
  storageReady: boolean;
  seen: Record<string, boolean>;
  /** The running tour and the step it is on (which may still be waiting for its target). */
  tourId: string | null;
  stepIndex: number;
  /**
   * What the overlay shows. While moving to the next step it keeps the previous
   * step until the new target is measured, so the overlay does not flicker.
   */
  presented: PresentedStep | null;
  /** The running tour is on hold (its target went away); `resumeTour` continues it. */
  paused: boolean;
  /** Changes when the set of tours changes (for help lists). */
  toursRevision: number;
  /** The open tip (a hotspot's or Smart Tip's card), if any. */
  tip: PresentedTip | null;
  /** Changes when the app context or the checklists change (items with `when` are re-checked). */
  contextRevision: number;
}

export interface TourEngineOptions {
  tours: Record<string, Tour>;
  storage?: StorageAdapter;
  /** Whose seen tours to load and save; null/undefined: one set for the device. */
  userId?: string | null;
  missingTargetTimeoutMs?: number;
  /** The user asked for less motion (system setting): scroll targets into view without animating. */
  reduceMotion?: boolean;
  autoStartDelayMs?: number;
  /** Tours that start by themselves (`autoStart`), at most this many per app session. Default: no limit. */
  maxAutoStartsPerSession?: number;
  /**
   * After a tour that started by itself ends, wait at least this long (ms) before the
   * next one starts by itself. Kept across app restarts (with the seen tours). Default: 0.
   */
  autoStartCooldownMs?: number;
  /** App state for `canStart` and step `when`. */
  context?: TourContext;
  /** A tour's `canStart` refused a start requested with `startTour` (not auto-start). */
  onStartBlocked?: (tour: Tour, reason: string) => void;
  /** Analytics: called for everything that happens in a tour (see `TourEvent`). */
  onEvent?: (event: TourEvent) => void;
  /** Checklists (e.g. "Getting started"), keyed by id. */
  checklists?: Record<string, Checklist>;
}

/** A `TourEvent` without the fields the engine fills in. */
type TourEventBody = TourEvent extends infer E
  ? E extends TourEvent
    ? Omit<E, 'eventId' | 'runId' | 'tourId' | 'tourKind' | 'timestamp'>
    : never
  : never;

let runCounter = 0;
/** Unique enough for run and event ids on a backend (not a secure id). */
const createId = () =>
  `${Date.now().toString(36)}-${(++runCounter).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** A press on a target only counts if the finger moved less than this (not a scroll). */
export const PRESS_SLOP = 10;

/** Seen tours of the device (no `userId`). Kept from 1.x: existing installs depend on it. */
export const STORAGE_KEY = '@rn-dap:seen_tours';
/** Seen tours of one user. */
export const userStorageKey = (userId: string) => `${STORAGE_KEY}:user:${userId}`;
/** When a tour that started by itself last ended, for `autoStartCooldownMs` (per user, like the seen tours). */
export const autoStartStateKey = (userId: string | null) =>
  `${userId === null ? STORAGE_KEY : userStorageKey(userId)}:auto`;
/** Set once the device's seen tours have been copied to a user, so only the first user inherits them. */
export const MIGRATED_KEY = `${STORAGE_KEY}:migrated`;

/**
 * What is stored per tour: `true` (seen; written before tours had versions, and for
 * tours without one) or the version that was seen.
 */
type StoredSeen = Record<string, true | number>;

const parseStoredSeen = (raw: string | null): StoredSeen | null => {
  const parsed = raw ? JSON.parse(raw) : null;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const stored: StoredSeen = {};
  for (const [id, value] of Object.entries(parsed)) {
    if (value === true || (typeof value === 'number' && Number.isFinite(value))) stored[id] = value;
  }
  return stored;
};

const readLastAutoEndedAt = (raw: string | null): number => {
  try {
    const value = raw ? JSON.parse(raw)?.lastEndedAt : 0;
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
};

/** Seen if the version seen (`true` = 1) is at least the tour's (none = 1). */
const isSeenVersion = (value: true | number | undefined, tour: Tour | undefined) =>
  value !== undefined && (value === true ? 1 : value) >= (tour?.version ?? 1);

const DEFAULT_MISSING_TARGET_TIMEOUT_MS = 3000;
const DEFAULT_AUTO_START_DELAY_MS = 300;
/** Let an animated scroll run this long before waiting for the target to stop moving. */
const SCROLL_SETTLE_MS = 250;
/** Retry interval while a registered target cannot be measured yet (e.g. it has no size). */
const MEASURE_RETRY_MS = 250;
/** Debounce for re-measuring the shown target after layout, rotation or keyboard changes. */
const REMEASURE_DEBOUNCE_MS = 50;
/**
 * After a step is shown, its target is measured again at these times (ms). Something
 * above it can still move it without a layout event on the target itself: a safe-area
 * inset applied once a drawer has slid in, a header growing, an image loading.
 */
const SETTLE_CHECKS_MS = [250, 600, 1200];
/**
 * While a step is shown, its target's position is checked this often (one native
 * measure). A scroll container around the target can move it at any time without a
 * layout event on it — e.g. the user drags on an element a step lets them use — and
 * the highlight follows. Nothing is scrolled and nothing re-renders unless it moved.
 */
const WATCH_INTERVAL_MS = 500;
/** A target counts as visible only if at least this much of it (pt, each way) is. */
const MIN_VISIBLE_PT = 4;

const cancelTimer = (timer: ReturnType<typeof setTimeout> | undefined) => {
  if (timer !== undefined) clearTimeout(timer);
};

const isScopeReady = (scope: ScopeHandle | null): boolean =>
  !scope || (scope.ready && isScopeReady(scope.parent));

/**
 * Tour state machine. Targets register a ref only; a target is measured when its
 * step becomes current (after scrolling it into view and waiting for it to stop
 * moving), and again when something may have moved it while it is shown.
 */
export class TourEngine {
  private store: Store<TourEngineState>;
  private tours: Record<string, Tour>;
  private storage?: StorageAdapter;
  private missingTargetTimeoutMs: number;
  private autoStartDelayMs: number;
  private maxAutoStartsPerSession = Infinity;
  private autoStartCooldownMs = 0;
  /** Tours started by themselves since the app started (or the user changed). */
  private autoStartsThisSession = 0;
  /** When the last tour that started by itself ended (ms since epoch; 0: never). */
  private lastAutoEndedAt = 0;
  private cooldownTimer?: ReturnType<typeof setTimeout>;
  private context: TourContext;
  private checklists: Record<string, Checklist> = {};
  private reduceMotion = false;
  private onStartBlocked?: (tour: Tour, reason: string) => void;
  private onEvent?: (event: TourEvent) => void;

  /** The running tour's run, for analytics. */
  private run: { id: string; startedAt: number; auto: boolean } | null = null;
  /** The open tip's run, for analytics, and its version (hotspots). */
  private tipRun: { id: string; startedAt: number; version?: number } | null = null;
  /** Changes on every openTip, so a slow measure of an older one is dropped. */
  private tipToken = 0;
  /** The step token whose step_shown event was sent (re-presenting the same step sends none). */
  private shownToken = -1;

  private targets = new Map<string, TargetHandle[]>();
  /** Lists registered with `TourScrollable name`, for steps with `scrollToIndex`. */
  private lists = new Map<string, ScrollableHandle[]>();
  /** The step token whose `scrollToIndex` was done (once per step). */
  private indexScrolledToken = -1;
  /** Not auto-started again until the next launch (or resetTour); startTour still works. */
  private stoppedThisSession = new Set<string>();
  /** Work requested before storage finished loading; run in order once it has. */
  private pendingOps: Array<() => void> = [];
  private storageLoadStarted = false;
  private userId: string | null;
  /** Changes with every load, so a load for a previous user is thrown away. */
  private loadGeneration = 0;
  /** As stored (with versions); `state.seen` is derived from it and the current tours. */
  private storedSeen: StoredSeen = {};
  private warnedDuplicates = new Set<string>();

  /** Changes whenever the current step changes, cancelling async work for the old one. */
  private stepToken = 0;
  /** The step token whose beforeEnter has finished; its target may be looked for. */
  private enteredToken = -1;
  /** Changes on every reveal attempt, so only the latest attempt applies its result. */
  private revealRun = 0;

  private missingTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private remeasureTimer?: ReturnType<typeof setTimeout>;
  private settleTimers: Array<ReturnType<typeof setTimeout>> = [];
  private watchTimer?: ReturnType<typeof setInterval>;
  /** A follow measurement is in progress (so checks don't pile up while it runs). */
  private following = false;
  /**
   * The step token whose shown target was scrolled out of view: the step is hidden and
   * the watch keeps checking, to show it again when it is scrolled back.
   */
  private scrolledOutToken = -1;
  private autoStartTimer?: ReturnType<typeof setTimeout>;

  constructor(options: TourEngineOptions) {
    this.tours = options.tours;
    this.storage = options.storage;
    this.userId = options.userId ?? null;
    this.missingTargetTimeoutMs = options.missingTargetTimeoutMs ?? DEFAULT_MISSING_TARGET_TIMEOUT_MS;
    this.autoStartDelayMs = options.autoStartDelayMs ?? DEFAULT_AUTO_START_DELAY_MS;
    this.maxAutoStartsPerSession = options.maxAutoStartsPerSession ?? Infinity;
    this.autoStartCooldownMs = options.autoStartCooldownMs ?? 0;
    this.context = options.context ?? {};
    this.checklists = options.checklists ?? {};
    this.reduceMotion = options.reduceMotion ?? false;
    this.onStartBlocked = options.onStartBlocked;
    this.onEvent = options.onEvent;
    this.store = createStore<TourEngineState>({
      storageReady: !options.storage,
      seen: {},
      tourId: null,
      stepIndex: 0,
      presented: null,
      paused: false,
      toursRevision: 0,
      tip: null,
      contextRevision: 0,
    });
  }

  getState = () => this.store.getState();

  subscribe = (listener: () => void) => this.store.subscribe(listener);

  getTour = (tourId: string): Tour | null => this.tours[tourId] ?? null;

  getTours = (): Tour[] => Object.values(this.tours);

  getContext = (): TourContext => this.context;

  /** Indexes of the tour's steps that are shown (their `when` passes right now). */
  getShownStepIndexes = (tourId: string): number[] => {
    const tour = this.tours[tourId];
    return tour ? tour.steps.map((_, i) => i).filter(i => this.isShown(tour, i)) : [];
  };

  setOptions(options: Partial<Omit<TourEngineOptions, 'storage'>>) {
    if (options.missingTargetTimeoutMs !== undefined)
      this.missingTargetTimeoutMs = options.missingTargetTimeoutMs;
    if (options.autoStartDelayMs !== undefined) this.autoStartDelayMs = options.autoStartDelayMs;
    if ('maxAutoStartsPerSession' in options) {
      this.maxAutoStartsPerSession = options.maxAutoStartsPerSession ?? Infinity;
    }
    if ('autoStartCooldownMs' in options) this.autoStartCooldownMs = options.autoStartCooldownMs ?? 0;
    if (options.reduceMotion !== undefined) this.reduceMotion = options.reduceMotion;
    if (
      (options.context !== undefined && options.context !== this.context) ||
      (options.checklists !== undefined && options.checklists !== this.checklists)
    ) {
      if (options.context !== undefined) this.context = options.context;
      if (options.checklists !== undefined) this.checklists = options.checklists;
      this.store.setState({ contextRevision: this.getState().contextRevision + 1 });
    }
    if ('onStartBlocked' in options) this.onStartBlocked = options.onStartBlocked;
    if ('onEvent' in options) this.onEvent = options.onEvent;
    if (options.tours && options.tours !== this.tours) {
      this.tours = options.tours;
      this.store.setState({
        toursRevision: this.getState().toursRevision + 1,
        // A tour's version may have changed.
        seen: this.deriveSeen(),
      });
      const { tourId } = this.getState();
      if (tourId && !this.tours[tourId]) {
        this.finish(false, 'removed');
      } else {
        this.scheduleAutoStart();
      }
    }
  }

  // ---------------------------------------------------------------- storage

  /** Reads seen tours once (for the current user). Safe to call more than once. */
  async loadStorage() {
    if (!this.storage || this.storageLoadStarted) return;
    this.storageLoadStarted = true;
    await this.load();
  }

  /**
   * Switches whose seen tours are used. A running tour ends without being marked
   * seen; tours the new user hasn't seen can auto-start again.
   */
  setUserId = (userId: string | null) => {
    const next = userId ?? null;
    if (next === this.userId) return;
    this.userId = next;
    if (this.getState().tourId) this.finish(false, 'app');
    this.closeTip('app');
    this.stoppedThisSession.clear();
    this.storedSeen = {};
    // A new user starts a new session; their own cooldown is loaded with their seen tours.
    this.autoStartsThisSession = 0;
    this.lastAutoEndedAt = 0;
    cancelTimer(this.cooldownTimer);
    if (!this.storage) {
      // Nothing is kept between users without storage.
      this.store.setState({ seen: {} });
      this.scheduleAutoStart();
      return;
    }
    // Before the provider has asked for the first load, there is nothing to reload.
    if (!this.storageLoadStarted) return;
    cancelTimer(this.autoStartTimer);
    this.store.setState({ seen: {}, storageReady: false });
    this.load();
  };

  private async load() {
    const adapter = this.storage;
    if (!adapter) return;
    const generation = ++this.loadGeneration;
    const userId = this.userId;

    let stored: StoredSeen = {};
    let lastAutoEndedAt = 0;
    try {
      stored = (await this.readStoredSeen(adapter, userId)) ?? {};
      // Only read when a quiet gap is used (no extra storage read otherwise).
      if (this.autoStartCooldownMs > 0) {
        lastAutoEndedAt = readLastAutoEndedAt(await adapter.getItem(autoStartStateKey(userId)));
      }
    } catch (e) {
      console.error('[rn-smart-tour] failed to load storage', e);
    }
    // The user changed while this was loading: the newer load applies instead.
    if (generation !== this.loadGeneration) return;

    this.storedSeen = stored;
    this.lastAutoEndedAt = lastAutoEndedAt;
    this.store.setState({ seen: this.deriveSeen(), storageReady: true });
    const ops = this.pendingOps;
    this.pendingOps = [];
    ops.forEach(op => op());
    this.scheduleAutoStart();
  }

  /**
   * The user's seen tours. The first user to sign in on a device that already has
   * seen tours stored without a user (1.x, or 2.0 without `userId`) takes them over,
   * so the device's owner isn't shown every tour again; later users start fresh.
   */
  private async readStoredSeen(adapter: StorageAdapter, userId: string | null): Promise<StoredSeen | null> {
    if (userId === null) return parseStoredSeen(await adapter.getItem(STORAGE_KEY));

    const key = userStorageKey(userId);
    const own = parseStoredSeen(await adapter.getItem(key));
    if (own) return own;
    if (await adapter.getItem(MIGRATED_KEY)) return null;

    const device = parseStoredSeen(await adapter.getItem(STORAGE_KEY));
    const hasDevice = !!device && Object.keys(device).length > 0;
    // A failed write only means the copy is tried again next launch.
    try {
      await adapter.setItem(MIGRATED_KEY, '1');
      if (hasDevice) await adapter.setItem(key, JSON.stringify(device));
    } catch (e) {
      console.error('[rn-smart-tour] failed to save storage', e);
    }
    return hasDevice ? device : null;
  }

  /** `state.seen`: tours whose seen version is at least their current one. */
  private deriveSeen(): Record<string, boolean> {
    const seen: Record<string, boolean> = {};
    for (const [id, value] of Object.entries(this.storedSeen)) {
      if (isSeenVersion(value, this.tours[id])) seen[id] = true;
    }
    return seen;
  }

  private whenStorageReady(op: () => void) {
    if (this.getState().storageReady) {
      op();
    } else {
      this.pendingOps.push(op);
    }
  }

  private persistSeen(next: StoredSeen) {
    this.storedSeen = next;
    this.store.setState({ seen: this.deriveSeen() });
    const adapter = this.storage;
    if (adapter) {
      const key = this.userId === null ? STORAGE_KEY : userStorageKey(this.userId);
      Promise.resolve()
        .then(() => adapter.setItem(key, JSON.stringify(next)))
        .catch(e => {
          console.error('[rn-smart-tour] failed to save storage', e);
        });
    }
  }

  /** A tour that started by itself has ended: the cooldown runs from now. */
  private recordAutoEnd() {
    this.lastAutoEndedAt = Date.now();
    const adapter = this.storage;
    if (!adapter || this.autoStartCooldownMs <= 0) return;
    const key = autoStartStateKey(this.userId);
    const value = JSON.stringify({ lastEndedAt: this.lastAutoEndedAt });
    Promise.resolve()
      .then(() => adapter.setItem(key, value))
      .catch(e => {
        console.error('[rn-smart-tour] failed to save storage', e);
      });
  }

  // ---------------------------------------------------------------- checklists

  getChecklist = (id: string): Checklist | null => this.checklists[id] ?? null;

  /** The checklist's items whose `when` passes now. */
  getChecklistItems = (id: string): ChecklistItem[] => {
    const checklist = this.checklists[id];
    if (!checklist) return [];
    return checklist.items.filter(item => {
      if (!item.when) return true;
      try {
        return !!item.when(this.context);
      } catch (e) {
        console.error('[rn-smart-tour] checklist item when() failed', e);
        return true;
      }
    });
  };

  isChecklistItemDone = (checklistId: string, itemId: string): boolean =>
    !!this.getState().seen[checklistItemKey(checklistId, itemId)];

  /** Ticks a checklist item off, e.g. when the app knows the user did the task. */
  completeChecklistItem = (
    checklistId: string,
    itemId: string,
    trigger: 'tour' | 'event' | 'app' = 'app',
  ) => {
    this.whenStorageReady(() => {
      const checklist = this.checklists[checklistId];
      if (!checklist?.items.some(item => item.id === itemId)) return;
      const key = checklistItemKey(checklistId, itemId);
      if (this.storedSeen[key]) return;
      this.persistSeen({ ...this.storedSeen, [key]: true });

      const items = this.getChecklistItems(checklistId);
      const done = items.filter(item => this.storedSeen[checklistItemKey(checklistId, item.id)]).length;
      const runId = createId();
      this.track(
        checklistId,
        { type: 'checklist_item_completed', itemId, trigger, done, total: items.length },
        runId,
        'checklist',
      );
      if (items.length > 0 && done === items.length) {
        this.track(checklistId, { type: 'checklist_completed', total: items.length }, runId, 'checklist');
      }
    });
  };

  /** The user hid the checklist (kept per user). */
  dismissChecklist = (checklistId: string) => {
    this.whenStorageReady(() => {
      if (!this.checklists[checklistId] || this.storedSeen[checklistDismissedKey(checklistId)]) return;
      this.persistSeen({ ...this.storedSeen, [checklistDismissedKey(checklistId)]: true });
      const items = this.getChecklistItems(checklistId);
      const done = items.filter(item => this.storedSeen[checklistItemKey(checklistId, item.id)]).length;
      this.track(
        checklistId,
        { type: 'checklist_dismissed', done, total: items.length },
        createId(),
        'checklist',
      );
    });
  };

  /** Clears a checklist's progress and shows it again. */
  resetChecklist = (checklistId: string) => {
    this.whenStorageReady(() => {
      const prefix = `checklist:${checklistId}:`;
      const next = { ...this.storedSeen };
      let changed = false;
      for (const key of Object.keys(next)) {
        if (key.startsWith(prefix)) {
          delete next[key];
          changed = true;
        }
      }
      if (changed) this.persistSeen(next);
    });
  };

  // ---------------------------------------------------------------- tips

  /** Whether the hotspot (at this version) was opened by this user. */
  isHotspotSeen = (id: string, version?: number): boolean =>
    !!this.getState().seen[hotspotSeenKey(id, version)];

  /**
   * Shows a hotspot's or Smart Tip's card next to its element (`handle`), if the element
   * is visible and no tour is running. Replaces a tip that is open.
   */
  openTip = async (spec: TipSpec, handle: TargetHandle) => {
    if (this.getState().tourId) return;
    const token = ++this.tipToken;
    const rect = await measureInWindow(handle.ref.current);
    const visible = rect ? await this.visiblePart(handle, rect) : null;
    if (token !== this.tipToken || !visible || this.getState().tourId) return;

    this.closeTip('app');
    cancelTimer(this.autoStartTimer);
    this.tipRun = { id: createId(), startedAt: Date.now(), version: spec.version };
    this.store.setState({
      tip: {
        id: spec.id,
        kind: spec.kind,
        title: spec.title,
        description: spec.description,
        rect: visible,
        hostId: handle.host?.id ?? null,
      },
    });
    this.track(spec.id, { type: 'tip_opened' }, this.tipRun.id, spec.kind);
  };

  /**
   * Closes the open tip. Closing a hotspot's tip on purpose (Got it, a tap outside) marks
   * the hotspot seen, so its dot doesn't show again.
   */
  closeTip = (reason: TipCloseReason = 'app') => {
    const { tip } = this.getState();
    this.tipToken++;
    if (!tip) return;
    const run = this.tipRun;
    this.tipRun = null;
    this.store.setState({ tip: null });
    if (tip.kind === 'hotspot' && (reason === 'got_it' || reason === 'outside')) {
      this.persistSeen({ ...this.storedSeen, [hotspotSeenKey(tip.id, run?.version)]: true });
    }
    if (run) {
      this.track(
        tip.id,
        { type: 'tip_closed', reason, durationMs: Date.now() - run.startedAt },
        run.id,
        tip.kind,
      );
    }
    if (reason !== 'tour') this.scheduleAutoStart();
  };

  // ---------------------------------------------------------------- targets

  /** Registers a target; returns its unregister function. */
  registerTarget(name: string, handle: TargetHandle): () => void {
    const list = this.targets.get(name) ?? [];
    list.push(handle);
    this.targets.set(name, list);
    this.onTargetsChanged(name);

    return () => {
      const current = this.targets.get(name);
      if (!current) return;
      const index = current.indexOf(handle);
      if (index >= 0) current.splice(index, 1);
      if (current.length === 0) this.targets.delete(name);
      this.onTargetsChanged(name);
    };
  }

  /** Registers a named list (`TourScrollable name`); returns its unregister function. */
  registerList(name: string, handle: ScrollableHandle): () => void {
    const list = this.lists.get(name) ?? [];
    list.push(handle);
    this.lists.set(name, list);
    this.scrollToIndexIfNeeded();

    return () => {
      const current = this.lists.get(name);
      if (!current) return;
      const index = current.indexOf(handle);
      if (index >= 0) current.splice(index, 1);
      if (current.length === 0) this.lists.delete(name);
    };
  }

  /** A TourScope became ready or stopped being ready. */
  notifyScopeChanged() {
    this.onTargetsChanged(null);
  }

  /** A target's layout changed; re-measure it if it is the one being shown. */
  notifyTargetLayout(name: string) {
    if (this.currentStep()?.targetId === name) this.requestRemeasure();
  }

  /** The user tapped a target. Moves on if the shown step waits for that tap. */
  notifyTargetPress(name: string) {
    const step = this.currentStep();
    if (step?.advanceOn === 'press' && step.targetId === name && this.isCurrentStepPresented()) {
      this.nextStep();
    }
  }

  /** The app reports something happened; moves on if the current step waits for it. */
  emit = (event: string) => {
    // Checklist items done by the user themselves (whether or not a tour is running).
    for (const checklist of Object.values(this.checklists)) {
      for (const item of checklist.items) {
        if (item.completeOnEvent === event) this.completeChecklistItem(checklist.id, item.id, 'event');
      }
    }
    const advanceOn = this.currentStep()?.advanceOn;
    if (!this.getState().paused && typeof advanceOn === 'object' && advanceOn.event === event) {
      this.nextStep();
    }
  };

  /** Something may have moved the shown target (rotation, keyboard, app foregrounded). */
  requestRemeasure() {
    if (!this.isCurrentStepPresented()) return;
    cancelTimer(this.remeasureTimer);
    this.remeasureTimer = setTimeout(() => this.reveal(), REMEASURE_DEBOUNCE_MS);
  }

  /** The newest registered handle for `name` whose scopes are all ready. */
  private resolveTarget(name: string): TargetHandle | null {
    const ready = (this.targets.get(name) ?? []).filter(h => h.ref.current && isScopeReady(h.scope));
    if (ready.length > 1 && __DEV__ && !this.warnedDuplicates.has(name)) {
      this.warnedDuplicates.add(name);
      console.warn(
        `[rn-smart-tour] ${ready.length} targets named "${name}" are on screen; using the most recently mounted. ` +
          'Wrap screens in TourScope (or NavigationTourScope) so only the focused one counts.',
      );
    }
    return ready[ready.length - 1] ?? null;
  }

  private onTargetsChanged(name: string | null) {
    this.scheduleAutoStart();

    const step = this.currentStep();
    if (!step?.targetId || this.getState().paused || (name !== null && name !== step.targetId)) return;

    if (this.resolveTarget(step.targetId)) {
      if (this.isCurrentStepPresented()) {
        this.requestRemeasure();
      } else {
        this.reveal();
      }
    } else if (this.isCurrentStepPresented()) {
      // The shown target went away (unmounted, or its screen lost focus): hide and wait for it.
      this.store.setState({ presented: null });
      this.armMissingTimer(this.stepToken, step);
    } else {
      // e.g. the list's screen became ready: the item may need scrolling to.
      this.scrollToIndexIfNeeded();
    }
  }

  // ---------------------------------------------------------------- tour actions

  startTour = (tourId: string, options?: StartTourOptions) => {
    this.whenStorageReady(() => this.start(tourId, options, false));
  };

  private start(tourId: string, options: StartTourOptions | undefined, isAutoStart: boolean) {
    const tour = this.tours[tourId];
    if (!tour) {
      console.warn(`[rn-smart-tour] Tour with id ${tourId} not found.`);
      return;
    }
    if (this.getState().seen[tourId] && !options?.force) return;

    const firstStep = this.findShownStep(tour, 0, 1);
    if (firstStep === null) {
      console.warn(`[rn-smart-tour] Tour with id ${tourId} has no steps to show.`);
      return;
    }

    const allowed = this.checkCanStart(tour);
    if (allowed !== true) {
      // Auto-starts are retried quietly on every target change: not worth an event.
      if (!isAutoStart) {
        this.track(tourId, { type: 'tour_blocked', reason: allowed }, createId());
        this.onStartBlocked?.(tour, allowed);
      }
      return;
    }

    // A tour takes over from an open tip.
    this.closeTip('tour');

    const running = this.getState();
    if (running.tourId && this.run) {
      this.track(running.tourId, {
        type: 'tour_exited',
        reason: 'replaced',
        stepIndex: running.stepIndex,
        durationMs: Date.now() - this.run.startedAt,
      });
      if (this.run.auto) this.recordAutoEnd();
    }

    if (isAutoStart) this.autoStartsThisSession++;
    this.run = { id: createId(), startedAt: Date.now(), auto: isAutoStart };
    this.store.setState({ tourId, stepIndex: firstStep, presented: null, paused: false });
    this.track(tourId, {
      type: 'tour_started',
      trigger: isAutoStart ? 'auto' : 'manual',
      stepCount: this.getShownStepIndexes(tourId).length,
    });
    this.enterStep();
  }

  /** true, or why the tour can't start. */
  private checkCanStart(tour: Tour): true | string {
    if (!tour.canStart) return true;
    try {
      const result = tour.canStart(this.context);
      if (result === true) return true;
      return typeof result === 'string' && result ? result : 'This tour cannot start right now.';
    } catch (e) {
      console.error('[rn-smart-tour] canStart failed', e);
      return 'This tour cannot start right now.';
    }
  }

  /** `reason` is for analytics; the built-in UI passes 'user' / 'back_button'. */
  stopTour = (markAsSeen = true, reason: TourExitReason = 'app') => {
    this.finish(markAsSeen, reason);
  };

  nextStep = () => {
    const { tourId, stepIndex } = this.getState();
    if (!tourId) return;
    const tour = this.tours[tourId];
    if (!tour) {
      this.finish(false, 'removed');
      return;
    }
    const next = this.findShownStep(tour, stepIndex + 1, 1);
    if (next === null) {
      // Finished the last step
      this.finish(true, 'completed');
    } else {
      this.store.setState({ stepIndex: next, paused: false });
      this.enterStep();
    }
  };

  prevStep = () => {
    const { tourId, stepIndex } = this.getState();
    const tour = tourId ? this.tours[tourId] : undefined;
    if (!tour) return;
    const previous = this.findShownStep(tour, stepIndex - 1, -1);
    if (previous === null) return;
    this.store.setState({ stepIndex: previous, paused: false });
    this.enterStep();
  };

  /** Puts the running tour on hold: hidden, until `resumeTour` (or a new tour). */
  pauseTour = () => {
    this.pause('app');
  };

  private pause(reason: 'app' | 'target_missing') {
    const { tourId, stepIndex, paused } = this.getState();
    if (!tourId || paused) return;
    this.stepToken++;
    this.clearStepTimers();
    this.store.setState({ paused: true, presented: null });
    this.track(tourId, { type: 'tour_paused', reason, stepIndex });
  }

  /**
   * Continues a paused tour from the latest step (up to the one it paused on) whose
   * target is on screen now, so the user is guided back from wherever they went;
   * from the first step if none is.
   */
  resumeTour = () => {
    this.resume().catch(e => console.error('[rn-smart-tour] resume failed', e));
  };

  /** Changes on every resume, so only the latest one applies. */
  private resumeRun = 0;

  /**
   * Continues a paused tour from the latest step (up to the one it paused on) whose
   * target is on screen now — registered in an active scope *and* inside the window —
   * so the user is guided back from wherever they went; from the first step if none is.
   */
  private async resume() {
    const { tourId, stepIndex, paused } = this.getState();
    const tour = tourId ? this.tours[tourId] : undefined;
    if (!tour || !paused) return;
    const run = ++this.resumeRun;

    let resumeAt: number | null = null;
    for (let i = stepIndex; i >= 0 && resumeAt === null; i--) {
      const targetId = tour.steps[i].targetId;
      const handle = targetId && this.isShown(tour, i) ? this.resolveTarget(targetId) : null;
      if (!handle) continue;
      const rect = await measureInWindow(handle.ref.current);
      const reachable = rect ? await this.isReachable(handle, rect) : false;
      if (run !== this.resumeRun || this.getState().tourId !== tourId || !this.getState().paused) return;
      if (reachable) resumeAt = i;
    }
    resumeAt = resumeAt ?? this.findShownStep(tour, 0, 1);
    if (resumeAt === null) {
      this.finish(false, 'app');
      return;
    }
    this.store.setState({ stepIndex: resumeAt, paused: false, presented: null });
    this.track(tourId!, { type: 'tour_resumed', stepIndex: resumeAt });
    this.enterStep();
  }

  /**
   * Whether `prevStep` would show something now: there is a previous shown step, and
   * its target (if any) is registered in an active scope. For the card's Back button.
   */
  canGoBack = (): boolean => {
    const { tourId, stepIndex } = this.getState();
    const tour = tourId ? this.tours[tourId] : undefined;
    if (!tour) return false;
    const previous = this.findShownStep(tour, stepIndex - 1, -1);
    if (previous === null) return false;
    const targetId = tour.steps[previous].targetId;
    return !targetId || !!this.resolveTarget(targetId);
  };

  /**
   * Visible now, or scrolled out of a scroll container that is itself on screen (showing
   * the step scrolls it back). A target in a closed drawer or on a screen behind is neither.
   */
  private async isReachable(handle: TargetHandle, rect: Rect): Promise<boolean> {
    if (await this.visiblePart(handle, rect)) return true;
    let outermost = handle.scrollable;
    while (outermost?.parent) outermost = outermost.parent;
    if (!outermost) return false;
    const viewport = await measureViewport(outermost.ref.current, outermost.insets);
    const screen = windowRect();
    return !!viewport && (!screen || !!intersect(viewport, screen));
  }

  /** Whether the step's `when` lets it show (a throwing `when` counts as shown). */
  private isShown(tour: Tour, index: number) {
    const when = tour.steps[index]?.when;
    if (!when) return true;
    try {
      return !!when(this.context);
    } catch (e) {
      console.error('[rn-smart-tour] step when() failed', e);
      return true;
    }
  }

  /** The first shown step from `from`, moving by `direction`; null if there is none. */
  private findShownStep(tour: Tour, from: number, direction: 1 | -1): number | null {
    for (let i = from; i >= 0 && i < tour.steps.length; i += direction) {
      if (this.isShown(tour, i)) return i;
    }
    return null;
  }

  resetTour = (tourId: string) => {
    this.whenStorageReady(() => {
      this.stoppedThisSession.delete(tourId);
      if (tourId in this.storedSeen) {
        const next = { ...this.storedSeen };
        delete next[tourId];
        this.persistSeen(next);
      }
      this.scheduleAutoStart();
    });
  };

  resetAll = () => {
    this.whenStorageReady(() => {
      this.stoppedThisSession.clear();
      this.persistSeen({});
      this.scheduleAutoStart();
    });
  };

  /** Cancels timers and in-flight work. The engine stays usable (React StrictMode remounts). */
  dispose() {
    this.stepToken++;
    this.clearStepTimers();
    cancelTimer(this.autoStartTimer);
    cancelTimer(this.cooldownTimer);
  }

  // ---------------------------------------------------------------- step lifecycle

  private currentStep(): TourStep | null {
    const { tourId, stepIndex } = this.getState();
    return (tourId && this.tours[tourId]?.steps[stepIndex]) || null;
  }

  private isCurrentStepPresented() {
    const { tourId, stepIndex, presented } = this.getState();
    return !!presented && presented.tourId === tourId && presented.stepIndex === stepIndex;
  }

  /**
   * Re-measures the shown step a few times after it appears (see SETTLE_CHECKS_MS).
   * Scheduled when the step appears (also when its target comes back), not on
   * re-measures, so the checks never schedule more checks.
   */
  private scheduleSettleChecks(token: number) {
    this.settleTimers.forEach(cancelTimer);
    this.settleTimers = SETTLE_CHECKS_MS.map(ms =>
      setTimeout(() => {
        if (token === this.stepToken) this.checkPosition(token);
      }, ms),
    );
  }

  /** Checks the shown target's position every WATCH_INTERVAL_MS (see there). */
  private startWatch(token: number) {
    if (this.watchTimer !== undefined) clearInterval(this.watchTimer);
    this.watchTimer = setInterval(() => this.checkPosition(token), WATCH_INTERVAL_MS);
  }

  /**
   * The part of the target that can be seen: `rect` clipped to the window and to every
   * scroll container it sits in (a scroll view clips its content, e.g. under a fixed
   * header). Null if (almost) nothing of it is visible.
   */
  private async visiblePart(handle: TargetHandle, rect: Rect): Promise<Rect | null> {
    const screen = windowRect();
    let clip: Rect | null = screen ? intersect(rect, screen) : rect;
    for (let scrollable = handle.scrollable; scrollable && clip; scrollable = scrollable.parent ?? null) {
      const viewport = await measureViewport(scrollable.ref.current, scrollable.insets);
      if (viewport) clip = intersect(clip, viewport);
    }
    return clip && clip.width >= MIN_VISIBLE_PT && clip.height >= MIN_VISIBLE_PT ? clip : null;
  }

  /**
   * Measure-only check of the shown target (no scrolling, so it never fights the user):
   * follows it if it moved, hides the step if it was scrolled out of view (the missing
   * target rule then applies), and shows it again if it is scrolled back.
   */
  private async checkPosition(token: number) {
    if (this.following || token !== this.stepToken || this.getState().paused) return;
    const scrolledOut = this.scrolledOutToken === token;
    if (!scrolledOut && !this.isCurrentStepPresented()) return;
    const step = this.currentStep();
    const targetId = step?.targetId;
    const handle = targetId ? this.resolveTarget(targetId) : null;
    if (!step || !handle) return;
    const shown = this.getState().presented?.rect ?? null;

    this.following = true;
    try {
      const now = await measureInWindow(handle.ref.current);
      if (!now || token !== this.stepToken) return;
      const visibleNow = await this.visiblePart(handle, now);
      if (token !== this.stepToken) return;
      if (visibleNow && shown && isSameRect(visibleNow, shown)) return;

      if (!visibleNow) {
        if (!scrolledOut) {
          // Scrolled (or slid) out of view: hide the step; the missing-target timer bounds the wait.
          this.scrolledOutToken = token;
          this.store.setState({ presented: null });
          this.armMissingTimer(token, step);
        }
        return;
      }

      // It moved, or is back in view: wait for it to hold still (e.g. a scroll to finish).
      const rect = await measureStable(handle.ref.current, { isCancelled: () => token !== this.stepToken });
      if (
        !rect ||
        token !== this.stepToken ||
        this.getState().paused ||
        this.resolveTarget(targetId!) !== handle
      ) {
        return;
      }
      const visible = await this.visiblePart(handle, rect);
      if (!visible || token !== this.stepToken) return;
      const { tourId, stepIndex, presented } = this.getState();
      if (
        !tourId ||
        (presented?.rect && presented.stepIndex === stepIndex && isSameRect(presented.rect, visible))
      ) {
        return;
      }
      cancelTimer(this.missingTimer);
      this.scrolledOutToken = -1;
      this.store.setState({
        presented: { tourId, stepIndex, rect: visible, hostId: handle.host?.id ?? null },
      });
    } finally {
      this.following = false;
    }
  }

  private clearStepTimers() {
    if (this.watchTimer !== undefined) clearInterval(this.watchTimer);
    this.watchTimer = undefined;
    this.settleTimers.forEach(cancelTimer);
    this.settleTimers = [];
    cancelTimer(this.missingTimer);
    cancelTimer(this.retryTimer);
    cancelTimer(this.remeasureTimer);
  }

  private enterStep() {
    const token = ++this.stepToken;
    this.clearStepTimers();
    const step = this.currentStep();
    if (!step) {
      this.finish(false, 'removed');
      return;
    }

    const run = async () => {
      if (step.beforeEnter) {
        try {
          await step.beforeEnter();
        } catch (e) {
          console.error('[rn-smart-tour] beforeEnter failed', e);
        }
        if (token !== this.stepToken) return;
      }
      this.enteredToken = token;
      this.armMissingTimer(token, step);
      this.reveal();
    };
    run();
  }

  private armMissingTimer(token: number, step: TourStep) {
    cancelTimer(this.missingTimer);
    if (!step.targetId) return; // centred steps have nothing to wait for
    const timeoutMs = step.targetTimeoutMs ?? this.missingTargetTimeoutMs;
    this.missingTimer = setTimeout(() => {
      if (token !== this.stepToken) return;
      const { tourId, stepIndex } = this.getState();
      const isWalkthrough = tourId ? this.tours[tourId]?.kind === 'walkthrough' : false;
      const policy = step.onMissingTarget ?? (isWalkthrough ? 'pause' : 'end');
      if (__DEV__) {
        const outcome = { skip: 'Skipping the step.', pause: 'Pausing the tour.', end: 'Ending the tour.' }[
          policy
        ];
        console.warn(
          `[rn-smart-tour] Target "${step.targetId}" for step ${stepIndex + 1} of tour "${tourId}" ` +
            `was not found within ${timeoutMs}ms. ${outcome}`,
        );
      }
      if (tourId) {
        this.track(tourId, { type: 'target_missing', stepIndex, targetId: step.targetId!, outcome: policy });
      }
      if (policy === 'skip') {
        this.nextStep();
      } else if (policy === 'pause') {
        this.pause('target_missing');
      } else {
        this.finish(false, 'target_missing');
      }
    }, timeoutMs);
  }

  /** Finds, scrolls into view and measures the current step's target, then presents it. */
  private async reveal() {
    const token = this.stepToken;
    if (token !== this.enteredToken) return; // beforeEnter still running
    const run = ++this.revealRun;
    const cancelled = () => token !== this.stepToken || run !== this.revealRun;
    cancelTimer(this.retryTimer);

    const { tourId, stepIndex } = this.getState();
    const step = this.currentStep();
    if (!tourId || !step) return;

    if (!step.targetId) {
      // A centred card: nothing to find or measure.
      this.store.setState({ presented: { tourId, stepIndex, rect: null, hostId: null } });
      this.trackStepShown(token);
      return;
    }

    const handle = this.resolveTarget(step.targetId);
    if (!handle) {
      // Hide the previous step while waiting; a registration or scope change calls reveal again.
      this.store.setState({ presented: null });
      this.scrollToIndexIfNeeded();
      return;
    }

    const ref = handle.ref.current;
    // Every scroll container the target sits in, innermost first (e.g. a horizontal row,
    // then the vertical page around it). Each waits for the previous scroll to settle,
    // since it decides from where the target is on screen.
    for (let scrollable = handle.scrollable; scrollable; scrollable = scrollable.parent ?? null) {
      const scrolled = await scrollIntoView(ref, scrollable.ref.current, {
        horizontal: scrollable.horizontal,
        animated: !this.reduceMotion,
        insets: scrollable.insets,
      });
      if (cancelled()) return;
      if (scrolled) {
        // Don't leave the previous step's overlay up while the content scrolls under it.
        if (!this.isCurrentStepPresented()) this.store.setState({ presented: null });
        // An instant scroll only needs a frame to lay out; measureStable then waits for it to hold still.
        await (this.reduceMotion ? nextFrame() : delay(SCROLL_SETTLE_MS));
        if (cancelled()) return;
      }
    }

    const measured = await measureStable(ref, { isCancelled: cancelled });
    if (cancelled()) return;
    // What is drawn is the visible part: clipped to the window and its scroll containers.
    const rect = measured ? await this.visiblePart(handle, measured) : null;
    if (cancelled()) return;

    // Not measurable yet, not visible (entirely off screen — e.g. a drawer that hasn't
    // slid in — or clipped away), or its scope stopped being ready while measuring (e.g.
    // a screen transition started): try again shortly. The missing-target timer bounds the wait.
    if (!rect || this.resolveTarget(step.targetId) !== handle) {
      if (measured && !rect && this.isCurrentStepPresented()) {
        this.store.setState({ presented: null });
        this.armMissingTimer(token, step);
      }
      this.retryTimer = setTimeout(() => this.reveal(), MEASURE_RETRY_MS);
      return;
    }

    cancelTimer(this.missingTimer);
    const hostId = handle.host?.id ?? null;
    const { presented } = this.getState();
    if (
      presented &&
      presented.tourId === tourId &&
      presented.stepIndex === stepIndex &&
      presented.hostId === hostId &&
      presented.rect &&
      isSameRect(presented.rect, rect)
    ) {
      return;
    }
    const appeared = !this.isCurrentStepPresented();
    this.scrolledOutToken = -1;
    this.store.setState({ presented: { tourId, stepIndex, rect, hostId } });
    this.trackStepShown(token);
    if (appeared) {
      this.scheduleSettleChecks(token);
      this.startWatch(token);
    }
  }

  /**
   * For a step with `scrollToIndex` whose target isn't rendered: scrolls the named list
   * to the item, once per step, so it renders (its TourTarget then registers and the
   * step reveals it). Waits for beforeEnter and for the list to be on a ready screen.
   */
  private scrollToIndexIfNeeded() {
    const token = this.stepToken;
    const step = this.currentStep();
    const request = step?.scrollToIndex;
    if (!request || !step?.targetId || this.getState().paused) return;
    if (token !== this.enteredToken || token === this.indexScrolledToken) return;
    if (this.resolveTarget(step.targetId)) return;

    const ready = (this.lists.get(request.list) ?? []).filter(
      h => h.ref.current && isScopeReady(h.scope ?? null),
    );
    const listRef = ready[ready.length - 1]?.ref.current;
    if (!listRef) return; // registering the list (or its screen becoming ready) calls this again

    this.indexScrolledToken = token;
    if (typeof listRef.scrollToIndex !== 'function') {
      if (__DEV__) {
        console.warn(
          `[rn-smart-tour] scrollToIndex: the list "${request.list}" has no scrollToIndex ` +
            '(use a FlatList, SectionList or FlashList ref).',
        );
      }
      return;
    }
    try {
      listRef.scrollToIndex({ index: request.index, animated: !this.reduceMotion, viewPosition: 0.5 });
    } catch (e) {
      // FlatList throws for an item it hasn't measured unless it has getItemLayout or
      // onScrollToIndexFailed (see `scrollToIndexFailedHandler`).
      if (__DEV__) {
        console.warn(
          `[rn-smart-tour] scrollToIndex to item ${request.index} of "${request.list}" failed. ` +
            'Give the list getItemLayout, or onScrollToIndexFailed={scrollToIndexFailedHandler(listRef)}.',
          e,
        );
      }
    }
  }

  private finish(markAsSeen: boolean, outcome: 'completed' | TourExitReason) {
    const { tourId, stepIndex } = this.getState();
    if (!tourId) return;

    if (this.run) {
      const durationMs = Date.now() - this.run.startedAt;
      this.track(
        tourId,
        outcome === 'completed'
          ? { type: 'tour_completed', durationMs }
          : { type: 'tour_exited', reason: outcome, stepIndex, durationMs },
      );
      if (this.run.auto) this.recordAutoEnd();
    }
    this.run = null;

    this.stepToken++;
    this.clearStepTimers();
    this.stoppedThisSession.add(tourId);
    this.store.setState({ tourId: null, stepIndex: 0, presented: null, paused: false });
    if (markAsSeen) {
      this.persistSeen({ ...this.storedSeen, [tourId]: this.tours[tourId]?.version ?? true });
    }
    if (outcome === 'completed') {
      // Checklist items whose walkthrough this was.
      for (const checklist of Object.values(this.checklists)) {
        for (const item of checklist.items) {
          if (item.tourId === tourId && item.completeOnTour !== false) {
            this.completeChecklistItem(checklist.id, item.id, 'tour');
          }
        }
      }
    }
    this.scheduleAutoStart();
  }

  // ---------------------------------------------------------------- analytics

  private track(tourId: string, body: TourEventBody, runId = this.run?.id, tourKind?: TourEvent['tourKind']) {
    const onEvent = this.onEvent;
    if (!onEvent) return;
    try {
      onEvent({
        ...body,
        eventId: createId(),
        runId: runId ?? createId(),
        tourId,
        tourKind: tourKind ?? this.tours[tourId]?.kind ?? 'tour',
        timestamp: Date.now(),
      } as TourEvent);
    } catch (e) {
      console.error('[rn-smart-tour] onEvent failed', e);
    }
  }

  /** Once per entered step: re-presenting it (re-measure, target back on screen) sends nothing. */
  private trackStepShown(token: number) {
    if (token === this.shownToken) return;
    this.shownToken = token;
    const { tourId, stepIndex } = this.getState();
    const tour = tourId ? this.tours[tourId] : undefined;
    if (!tourId || !tour) return;
    const shown = this.getShownStepIndexes(tourId);
    this.track(tourId, {
      type: 'step_shown',
      stepIndex,
      stepNumber: shown.indexOf(stepIndex) + 1,
      stepCount: shown.length,
      targetId: tour.steps[stepIndex]?.targetId,
    });
  }

  // ---------------------------------------------------------------- auto-start

  /** Debounced so a screen's targets can all mount before a tour is picked. */
  private scheduleAutoStart() {
    const { storageReady, tourId } = this.getState();
    if (!storageReady || tourId) return;

    cancelTimer(this.autoStartTimer);
    this.autoStartTimer = setTimeout(() => {
      const state = this.getState();
      // A tip is open: closing it looks again.
      if (state.tourId || state.tip) return;
      // House rules for tours that start by themselves (tours the user starts are never held back).
      if (this.autoStartsThisSession >= this.maxAutoStartsPerSession) return;
      const wait = this.lastAutoEndedAt + this.autoStartCooldownMs - Date.now();
      if (wait > 0) {
        // Look again once the quiet gap is over.
        cancelTimer(this.cooldownTimer);
        this.cooldownTimer = setTimeout(() => this.scheduleAutoStart(), wait);
        return;
      }
      // Most important first; equal priority keeps the order of `tours`.
      const ids = Object.keys(this.tours)
        .map((id, order) => ({ id, order, priority: this.tours[id].priority ?? 0 }))
        .sort((a, b) => b.priority - a.priority || a.order - b.order)
        .map(entry => entry.id);
      for (const id of ids) {
        const tour = this.tours[id];
        if (!tour.autoStart || state.seen[id] || this.stoppedThisSession.has(id)) continue;
        // Starts when the first shown step with a target is on screen (centred intro
        // cards before it don't count: they would show anywhere).
        const anchor = tour.steps.find((step, i) => step.targetId && this.isShown(tour, i));
        if (anchor?.targetId && this.resolveTarget(anchor.targetId)) {
          this.start(id, undefined, true);
          break; // Start only one auto-tour at a time
        }
      }
    }, this.autoStartDelayMs);
  }
}
