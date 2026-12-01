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

/**
 * `useStartTourAfterDrawerClose`: once the drawer state says closed, wait this long
 * (ms) for its slide to finish before starting the tour.
 */
const DRAWER_CLOSE_SLIDE_MS = 450;
/** `useStartTourAfterDrawerClose`: start anyway after this long if the state never says closed. */
const DRAWER_CLOSE_TIMEOUT_MS = 2000;
const DRAWER_STATE_POLL_MS = 50;

/**
 * The part of a drawer navigator's `navigation` used here: the `navigation` prop of
 * `drawerContent`, whose `getState()` is the drawer's own state.
 *
 * Note: React Navigation's drawer emits its `transitionStart` / `transitionEnd` events to
 * its own key, which no listener receives (React Navigation 7), so nothing here relies
 * on them — open / closed comes from the drawer state.
 */
export interface DrawerNavigationLike {
  getState?: () => unknown;
  /** No longer used (see above); kept so existing `navigation` objects still type-check. */
  addListener?: (...args: any[]) => unknown;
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
  /** The `navigation` prop your `drawerContent` receives (its state says whether the drawer is open). */
  navigation?: DrawerNavigationLike;
  /**
   * Whether the drawer is open, if you already know it — e.g.
   * `useDrawerStatus() === 'open'` from `@react-navigation/drawer`. Overrides `navigation`.
   */
  open?: boolean;
  /**
   * The drawer is always shown (`drawerType: 'permanent'`, e.g. on a wide tablet):
   * its targets always count.
   */
  permanent?: boolean;
  children?: React.ReactNode;
}

/**
 * A TourScope for drawer content (React Navigation drawer v6/v7): active while the
 * drawer is open, inactive as soon as it is told to close.
 *
 * Drawer content stays mounted while the drawer is closed (off screen). This keeps a
 * tour from using its items then. While the drawer slides, the tour waits for an item
 * to be on screen and to hold still before showing it, and follows it if it moves.
 *
 * Open / closed is read from the drawer state each time the drawer content renders
 * (it re-renders on every drawer state change).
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
  open,
  permanent = false,
  children,
}) => {
  const isOpen = open ?? isDrawerOpenInState(navigation?.getState?.());
  return <TourScope active={permanent || isOpen}>{children}</TourScope>;
};

export interface StartTourAfterDrawerCloseOptions {
  /**
   * Once the drawer state says closed, wait this long (ms) for the slide to finish.
   * Default: 450.
   */
  slideMs?: number;
}

/**
 * Starts a tour once the drawer has closed, so the tour's dimmed overlay doesn't cover
 * the drawer sliding away (e.g. an "App Tour" item in the menu). Call the returned
 * function, then close the drawer or navigate:
 *
 * ```tsx
 * const startAfterClose = useStartTourAfterDrawerClose(props.navigation);
 * const replay = () => {
 *   startAfterClose('dashboard', { force: true });
 *   props.navigation.closeDrawer();
 * };
 * ```
 *
 * It waits for the drawer state to say closed (or 2 s), then `slideMs`. Calling it again
 * replaces the pending start; it is cancelled on unmount. The tour itself still waits
 * for its targets (e.g. a `NavigationTourScope` screen at rest).
 */
export function useStartTourAfterDrawerClose(
  navigation: DrawerNavigationLike,
  { slideMs = DRAWER_CLOSE_SLIDE_MS }: StartTourAfterDrawerCloseOptions = {},
): (tourId: string, options?: StartTourOptions) => void {
  const engine = useTourEngine();
  const cancelPending = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => cancelPending.current?.(), []);

  return useCallback(
    (tourId: string, options?: StartTourOptions) => {
      cancelPending.current?.();

      let timer: ReturnType<typeof setTimeout> | undefined;
      const startedAt = Date.now();
      const cancel = () => {
        if (timer !== undefined) clearTimeout(timer);
        cancelPending.current = undefined;
      };
      const start = () => {
        cancel();
        engine.startTour(tourId, options);
      };
      const waitForClosed = () => {
        const closed = !isDrawerOpenInState(navigation.getState?.());
        if (closed || Date.now() - startedAt >= DRAWER_CLOSE_TIMEOUT_MS) {
          timer = setTimeout(start, closed ? slideMs : 0);
        } else {
          timer = setTimeout(waitForClosed, DRAWER_STATE_POLL_MS);
        }
      };
      // The caller closes the drawer right after this call: look from the next tick.
      timer = setTimeout(waitForClosed, 0);
      cancelPending.current = cancel;
    },
    [engine, navigation, slideMs],
  );
}
