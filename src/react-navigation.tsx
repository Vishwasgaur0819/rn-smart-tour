/**
 * React Navigation integration: `import { NavigationTourScope } from 'rn-smart-tour/react-navigation'`.
 * Kept out of the main entry so apps without React Navigation don't need it installed.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useTourEngine } from './react/hooks';
import { TourScope } from './react/TourScope';
import type { StartTourOptions } from './types';

/**
 * In a stack, a screen that gains focus is ready once its push/pop animation reports
 * `transitionEnd`. The event can arrive well after focus (the native animation may
 * start late), so focus alone is not enough. If it never arrives, stop waiting after this.
 */
const STACK_TRANSITION_FALLBACK_MS = 1500;
/** A transition that starts but never reports its end (e.g. an interrupted swipe) is given up on after this. */
const TRANSITION_END_FALLBACK_MS = 1000;
/** Other navigators (tabs, drawer) report no transitions; allow e.g. a drawer to finish closing. */
const FOCUS_GRACE_MS = 300;

type NavigationWithEvents = {
  addListener: (event: string, callback: () => void) => () => void;
  getState?: () => { type?: string } | undefined;
};

export interface NavigationTourScopeProps {
  children?: React.ReactNode;
}

/**
 * A TourScope that is active only while its screen is focused and at rest.
 * Put it at the top of each screen with tour targets, so a screen kept mounted in
 * the background is never highlighted and targets are measured where they come to rest.
 */
export const NavigationTourScope: React.FC<NavigationTourScopeProps> = ({ children }) => {
  const navigation = useNavigation() as unknown as NavigationWithEvents;
  const isFocused = useIsFocused();
  const isInStack = navigation.getState?.()?.type === 'stack';
  const [isTransitioning, setTransitioning] = useState(false);
  /** Focused, and its transition has ended (or, outside a stack, the grace period has passed). */
  const [isSettled, setSettled] = useState(false);

  useEffect(() => {
    // Stack and native-stack navigators emit these; other navigators never do.
    const unsubscribeStart = navigation.addListener('transitionStart', () => setTransitioning(true));
    const unsubscribeEnd = navigation.addListener('transitionEnd', () => {
      setTransitioning(false);
      setSettled(true);
    });
    return () => {
      unsubscribeStart();
      unsubscribeEnd();
    };
  }, [navigation]);

  // Each time the screen gains focus, wait for it to come to rest.
  useEffect(() => {
    setSettled(false);
    if (!isFocused) return;
    const timer = setTimeout(
      () => {
        setTransitioning(false);
        setSettled(true);
      },
      isInStack ? STACK_TRANSITION_FALLBACK_MS : FOCUS_GRACE_MS,
    );
    return () => clearTimeout(timer);
  }, [isFocused, isInStack]);

  // Separate from the listeners so re-subscribing mid-transition can't drop it.
  useEffect(() => {
    if (!isTransitioning) return;
    const fallback = setTimeout(() => {
      setTransitioning(false);
      setSettled(true);
    }, TRANSITION_END_FALLBACK_MS);
    return () => clearTimeout(fallback);
  }, [isTransitioning]);

  return <TourScope active={isFocused && isSettled && !isTransitioning}>{children}</TourScope>;
};

// ---------------------------------------------------------------- drawer

/** A drawer that starts sliding but never reports the end (e.g. an interrupted swipe) counts as at rest after this. */
const DRAWER_TRANSITION_END_FALLBACK_MS = 1000;
/** `useStartTourAfterDrawerClose`: start anyway if the drawer reports no close (already closed, permanent drawer). */
const DRAWER_CLOSE_FALLBACK_MS = 600;

type DrawerTransitionEvent = { data?: { closing?: boolean } };

/** The parts of a drawer navigator's `navigation` used here (the `navigation` prop of `drawerContent`). */
export interface DrawerNavigationLike {
  addListener: (
    event: 'transitionStart' | 'transitionEnd',
    callback: (event: DrawerTransitionEvent) => void,
  ) => () => void;
  getState?: () => unknown;
}

/** Same rule as React Navigation's `getDrawerStatusFromState`, without depending on the drawer package. */
const isDrawerOpenInState = (state: unknown): boolean => {
  const { history, default: defaultStatus } = (state ?? {}) as {
    history?: Array<{ type?: string; status?: string }>;
    default?: string;
  };
  for (let i = (history?.length ?? 0) - 1; i >= 0; i--) {
    const entry = history![i];
    if (entry.type === 'drawer') return entry.status === 'open';
  }
  return defaultStatus === 'open';
};

export interface DrawerTourScopeProps {
  /** The `navigation` prop your `drawerContent` receives. */
  navigation: DrawerNavigationLike;
  /**
   * The drawer is always shown (`drawerType: 'permanent'`, e.g. on a wide tablet):
   * it never slides, so its targets always count.
   */
  permanent?: boolean;
  children?: React.ReactNode;
}

/**
 * A TourScope for drawer content (React Navigation drawer v6/v7): active only once
 * the drawer has finished sliding open, inactive again as soon as it starts to close.
 *
 * Drawer content stays mounted while the drawer is closed, off-screen and still. Without
 * this, a step could measure a drawer item there, before or during the slide (a transform,
 * which doesn't trigger a re-measure).
 *
 * ```tsx
 * <Drawer.Navigator drawerContent={props => (
 *   <DrawerTourScope navigation={props.navigation}>
 *     <DrawerContentScrollView {...props}>…</DrawerContentScrollView>
 *   </DrawerTourScope>
 * )} />
 * ```
 */
export const DrawerTourScope: React.FC<DrawerTourScopeProps> = ({
  navigation,
  permanent = false,
  children,
}) => {
  const [isOpen, setOpen] = useState(() => isDrawerOpenInState(navigation.getState?.()));
  const [isOpening, setOpening] = useState(false);

  useEffect(() => {
    const unsubscribeStart = navigation.addListener('transitionStart', event => {
      setOpen(false); // moving, either way
      setOpening(!event?.data?.closing);
    });
    const unsubscribeEnd = navigation.addListener('transitionEnd', event => {
      setOpening(false);
      setOpen(!event?.data?.closing);
    });
    return () => {
      unsubscribeStart();
      unsubscribeEnd();
    };
  }, [navigation]);

  // An opening slide that never reports its end: trust the navigation state.
  useEffect(() => {
    if (!isOpening) return;
    const fallback = setTimeout(() => {
      setOpening(false);
      setOpen(isDrawerOpenInState(navigation.getState?.()));
    }, DRAWER_TRANSITION_END_FALLBACK_MS);
    return () => clearTimeout(fallback);
  }, [isOpening, navigation]);

  return <TourScope active={permanent || isOpen}>{children}</TourScope>;
};

export interface StartTourAfterDrawerCloseOptions {
  /**
   * Start anyway after this long (ms) if the drawer reports no close: it was already
   * closed, or it is permanent and never slides. Default: 600.
   */
  fallbackMs?: number;
}

/**
 * Starts a tour once the drawer has finished closing, so the tour's dimmed overlay
 * never covers the drawer sliding away (e.g. an "App Tour" item in the drawer).
 * Call the returned function, then close the drawer or navigate:
 *
 * ```tsx
 * const startAfterClose = useStartTourAfterDrawerClose(props.navigation);
 * const replay = () => {
 *   startAfterClose('dashboard', { force: true });
 *   props.navigation.closeDrawer();
 * };
 * ```
 *
 * Calling it again replaces the pending start; it is cancelled on unmount. The tour
 * itself still waits for its targets (e.g. a `NavigationTourScope` screen at rest).
 */
export function useStartTourAfterDrawerClose(
  navigation: DrawerNavigationLike,
  { fallbackMs = DRAWER_CLOSE_FALLBACK_MS }: StartTourAfterDrawerCloseOptions = {},
): (tourId: string, options?: StartTourOptions) => void {
  const engine = useTourEngine();
  const cancelPending = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => cancelPending.current?.(), []);

  return useCallback(
    (tourId: string, options?: StartTourOptions) => {
      cancelPending.current?.();

      let unsubscribe: (() => void) | undefined;
      let fallback: ReturnType<typeof setTimeout> | undefined;
      const cancel = () => {
        if (fallback !== undefined) clearTimeout(fallback);
        unsubscribe?.();
        cancelPending.current = undefined;
      };
      const start = () => {
        cancel();
        engine.startTour(tourId, options);
      };

      unsubscribe = navigation.addListener('transitionEnd', event => {
        if (event?.data?.closing) start();
      });
      fallback = setTimeout(start, fallbackMs);
      cancelPending.current = cancel;
    },
    [engine, navigation, fallbackMs],
  );
}
