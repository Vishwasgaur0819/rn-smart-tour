import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { AppState, Dimensions, Keyboard } from 'react-native';
import { isTourEngine } from '../core/controller';
import type { TourController } from '../core/controller';
import { TourEngine } from '../core/TourEngine';
import type { Checklist, StorageAdapter, Tour, TourContext, TourEvent } from '../types';
import { useReduceMotionEnabled, useScreenReaderEnabled } from './accessibility';
import { TourAccessibilityContext, TourEngineContext, TourOverlayConfigContext } from './context';
import { TourOverlay } from './TourOverlay';
import type { TourOverlayProps } from './TourOverlay';

interface CommonProps extends TourOverlayProps {
  children: React.ReactNode;
  /**
   * App state that tours check: a tour's `canStart` and a step's `when` receive it,
   * e.g. `{ isOnline, isManager, hasDraftMtp }`.
   */
  context?: TourContext;
  /**
   * A tour's `canStart` refused a start requested with `startTour` (auto-starts are
   * skipped silently). Show `reason` to the user, e.g. in a toast.
   */
  onStartBlocked?: (tour: Tour, reason: string) => void;
  /**
   * Analytics: called for everything that happens in a tour — started, each step
   * shown, completed, exited (and why), blocked, paused, resumed, target missing.
   * Forward the events to your analytics backend.
   */
  onEvent?: (event: TourEvent) => void;
  /**
   * How long (ms) a step waits for its target to be on screen before the step's
   * `onMissingTarget` policy applies (by default the tour ends, unseen). Default: 3000.
   */
  missingTargetTimeoutMs?: number;
  /**
   * Tours that start by themselves (`autoStart`): at most this many per app session.
   * Tours started with `startTour` (a Help button, App Tour…) are never held back.
   * Default: no limit.
   */
  maxAutoStartsPerSession?: number;
  /** Checklists (e.g. "Getting started"), keyed by id. Read them with `useChecklist`. */
  checklists?: Record<string, Checklist>;
  /**
   * After a tour that started by itself ends, wait at least this long (ms) before the next
   * one starts by itself — kept across app restarts, per user. Default: 0.
   */
  autoStartCooldownMs?: number;
  /**
   * The signed-in user, so each user on a shared device has their own seen tours
   * (with a `storageAdapter`). Change it on sign-in / sign-out: a running tour ends
   * unseen and the new user's seen tours are loaded. The first user on a device that
   * already has seen tours stored without a user takes those over.
   * Leave out for one set of seen tours per device; with a `controller`, leaving it
   * out keeps the controller's own.
   */
  userId?: string | null;
}

export type TourProviderProps = CommonProps &
  (
    | {
        tours: Record<string, Tour>;
        /** Persists seen tours (AsyncStorage, MMKV, …). Read once, when the provider mounts. */
        storageAdapter?: StorageAdapter;
        controller?: undefined;
      }
    | {
        /** A controller from `createTourController`, to also drive tours from outside React. */
        controller: TourController;
        /** Replaces the controller's tours. */
        tours?: Record<string, Tour>;
        storageAdapter?: undefined;
      }
  );

export const TourProvider: React.FC<TourProviderProps> = ({
  children,
  tours,
  storageAdapter,
  controller,
  missingTargetTimeoutMs,
  renderTooltip,
  tooltipWidth,
  backdropColor,
  supportedOrientations,
  presentation,
  renderResumeChip,
  highlightColor,
  getStepAnnouncement,
  renderTip,
  hotspotColor,
  safeAreaInsets,
  context,
  onStartBlocked,
  onEvent,
  userId,
  maxAutoStartsPerSession,
  autoStartCooldownMs,
  checklists,
}) => {
  const [engine] = useState(() => {
    if (!controller)
      return new TourEngine({
        tours: tours ?? {},
        storage: storageAdapter,
        userId,
        missingTargetTimeoutMs,
        maxAutoStartsPerSession,
        autoStartCooldownMs,
        checklists,
      });
    if (!isTourEngine(controller))
      throw new Error('TourProvider: `controller` must come from createTourController');
    return controller;
  });

  useLayoutEffect(() => {
    engine.setOptions({
      tours,
      missingTargetTimeoutMs,
      context,
      // Only when passed: a controller may have its own (from createTourController).
      ...(onStartBlocked && { onStartBlocked }),
      ...(onEvent && { onEvent }),
      ...(maxAutoStartsPerSession !== undefined && { maxAutoStartsPerSession }),
      ...(autoStartCooldownMs !== undefined && { autoStartCooldownMs }),
      ...(checklists !== undefined && { checklists }),
    });
  }, [
    engine,
    tours,
    missingTargetTimeoutMs,
    context,
    onStartBlocked,
    onEvent,
    maxAutoStartsPerSession,
    autoStartCooldownMs,
    checklists,
  ]);

  // Before the storage load below on mount, so the first load is already the user's.
  useLayoutEffect(() => {
    if (userId !== undefined) engine.setUserId(userId);
  }, [engine, userId]);

  // Less motion: targets are scrolled into view without animating (the overlay doesn't fade either).
  const reduceMotion = useReduceMotionEnabled();
  const screenReaderEnabled = useScreenReaderEnabled();
  useLayoutEffect(() => {
    engine.setOptions({ reduceMotion });
  }, [engine, reduceMotion]);
  const accessibility = useMemo(
    () => ({ screenReaderEnabled, reduceMotion }),
    [screenReaderEnabled, reduceMotion],
  );

  useEffect(() => {
    engine.loadStorage();
    return () => engine.dispose();
  }, [engine]);

  // Things that can move the shown target without a layout event on it.
  useEffect(() => {
    const remeasure = () => engine.requestRemeasure();
    const subscriptions = [
      Dimensions.addEventListener('change', remeasure),
      Keyboard.addListener('keyboardDidShow', remeasure),
      Keyboard.addListener('keyboardDidHide', remeasure),
      AppState.addEventListener('change', state => state === 'active' && remeasure()),
    ];
    return () => subscriptions.forEach(subscription => subscription.remove());
  }, [engine]);

  // Shared with TourOverlayHosts, so steps inside app popups look the same.
  const overlayConfig = useMemo(
    () => ({
      renderTooltip,
      tooltipWidth,
      backdropColor,
      supportedOrientations,
      presentation,
      renderResumeChip,
      highlightColor,
      getStepAnnouncement,
      renderTip,
      hotspotColor,
      safeAreaInsets,
    }),
    [
      renderTooltip,
      tooltipWidth,
      backdropColor,
      supportedOrientations,
      presentation,
      renderResumeChip,
      highlightColor,
      getStepAnnouncement,
      renderTip,
      hotspotColor,
      safeAreaInsets,
    ],
  );

  return (
    <TourEngineContext.Provider value={engine}>
      <TourOverlayConfigContext.Provider value={overlayConfig}>
        <TourAccessibilityContext.Provider value={accessibility}>
          {children}
          <TourOverlay />
        </TourAccessibilityContext.Provider>
      </TourOverlayConfigContext.Provider>
    </TourEngineContext.Provider>
  );
};
