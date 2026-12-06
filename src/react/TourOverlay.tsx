import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  View,
  Text,
  StyleSheet,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import type { LayoutChangeEvent, ModalProps } from 'react-native';
import type { PresentedStep, PresentedTip, TourEngineState } from '../core/TourEngine';
import type { Tour, TourTipProps, TourTooltipProps } from '../types';
import { TourAccessibilityContext, TourOverlayConfigContext } from './context';
import { useTourEngine, useTourState } from './hooks';
import { placeTooltip } from './placement';

const DEFAULT_TOOLTIP_WIDTH = 280;
const DEFAULT_BACKDROP_COLOR = 'rgba(0, 0, 0, 0.6)';
const DEFAULT_HIGHLIGHT_COLOR = '#FFFFFF';
/** Gap (pts) between an element the user should tap and the ring drawn around it. */
const ACTION_RING_INSET = 3;
/**
 * Every orientation, so the overlay never conflicts with the app's own. iOS still
 * limits a Modal to the orientations in Info.plist; React Native's default
 * (['portrait']) made iOS throw in landscape-only apps.
 */
const ALL_ORIENTATIONS: NonNullable<ModalProps['supportedOrientations']> = [
  'portrait',
  'portrait-upside-down',
  'landscape',
  'landscape-left',
  'landscape-right',
];
/** Fade-in duration (ms) when the overlay appears. Hiding is instant. */
const FADE_IN_MS = 200;

export interface TourOverlayProps {
  /**
   * Renders the tooltip card, replacing the built-in one, e.g. with your design
   * system's components and theme. The card is placed next to the target for you.
   */
  renderTooltip?: (props: TourTooltipProps) => React.ReactNode;
  /** Width of the tooltip card (it is never wider than the screen allows). Default: 280. */
  tooltipWidth?: number;
  /** Color of the dimmed area around the target. Default: 'rgba(0, 0, 0, 0.6)'. */
  backdropColor?: string;
  /**
   * iOS orientations the overlay's Modal allows. Default: all of them (iOS then
   * limits it to the app's Info.plist). Pass your app's own list to match its modals.
   */
  supportedOrientations?: ModalProps['supportedOrientations'];
  /**
   * - `'root'` (default): drawn as a layer over the app, next to `TourProvider`'s
   *   children. The app's own modals and popups open above it and never conflict
   *   with it. `TourProvider` must wrap the whole app (as it normally does).
   * - `'modal'`: drawn in a React Native `Modal`. Only needed if a tour points at
   *   elements inside another Modal. On iOS only one modal can be presented at a
   *   time, so it can't show while another one is open, and vice versa.
   */
  presentation?: 'root' | 'modal';
  /** Renders the "Resume" chip shown while a tour is paused, replacing the built-in one. */
  renderResumeChip?: (props: ResumeChipProps) => React.ReactNode;
  /** Color of the ring around an element the user should tap (`advanceOn: 'press'`). Default: white. */
  highlightColor?: string;
  /**
   * What screen readers (VoiceOver, TalkBack) say when a step appears, e.g. to translate
   * it. Receives the same props as the card. Return null to say nothing. Default:
   * `defaultStepAnnouncement` ("Title. Description. Step 2 of 5.").
   */
  getStepAnnouncement?: (props: TourTooltipProps) => string | null;
  /** Draws the card of a hotspot or Smart Tip, replacing the built-in one. Call `close` for "Got it". */
  renderTip?: (props: TourTipProps) => React.ReactNode;
  /** Colour of a hotspot's dot and pulse. Default: '#2563EB'. */
  hotspotColor?: string;
  /**
   * The window's safe-area insets (status bar / notch, home indicator), e.g.
   * `useSafeAreaInsets()` from react-native-safe-area-context: cards stay clear of them.
   * Without it: 50 pt at the top on iPhone, 24 on iPad, the status bar on edge-to-edge
   * Android; none at the bottom.
   */
  safeAreaInsets?: { top?: number; bottom?: number };
}

/** The built-in card's hint for steps the user completes on the element itself. */
const actionHint = ({ step, isActionStep, isInteractive }: TourTooltipProps): string | null =>
  step.advanceOn === 'press' && isActionStep
    ? 'Tap the highlighted item to continue.'
    : isInteractive && !isActionStep
    ? 'Use the highlighted item, then tap Next.'
    : null;

/** What screen readers say for a step by default: title, description, hint and position. */
export const defaultStepAnnouncement = (props: TourTooltipProps): string =>
  [
    props.step.title,
    props.step.description,
    actionHint(props),
    props.stepCount > 1 ? `Step ${props.stepIndex + 1} of ${props.stepCount}` : null,
  ]
    .filter(Boolean)
    .map(part => (/[.!?]$/.test(part!) ? part : `${part}.`))
    .join(' ');

/** What a custom resume chip (`renderResumeChip`) receives. */
export interface ResumeChipProps {
  tour: Tour;
  /** Continue the tour. */
  resume: () => void;
  /** End it (not marked as seen). */
  dismiss: () => void;
}

const selectOverlay = (state: TourEngineState) => ({
  presented: state.presented,
  pausedTourId: state.paused ? state.tourId : null,
  // False while the next step's target is still being measured (the previous step stays drawn).
  isSettled:
    !!state.presented &&
    state.presented.tourId === state.tourId &&
    state.presented.stepIndex === state.stepIndex,
});

/**
 * Draws the current step. `TourProvider` renders the root one; a `TourOverlayHost`
 * renders one inside an app popup (`hostId`) for steps whose target is in it.
 * Settings come from the provider unless passed directly.
 */
const selectTip = (state: TourEngineState) => state.tip;

export const TourOverlay = ({ hostId, ...ownProps }: TourOverlayProps & { hostId?: string }) => {
  const props = { ...useContext(TourOverlayConfigContext), ...ownProps };
  const { presented, isSettled, pausedTourId } = useTourState(selectOverlay);
  const tip = useTourState(selectTip);
  // A hotspot's / Smart Tip's card (never at the same time as a tour: a tour closes it).
  if (tip && tip.hostId === (hostId ?? null)) {
    return <TipLayer {...props} hostId={hostId} tip={tip} />;
  }
  if (pausedTourId) {
    return hostId ? null : <ResumeChipHost tourId={pausedTourId} renderResumeChip={props.renderResumeChip} />;
  }
  if (!presented || presented.hostId !== (hostId ?? null)) return null;
  return <OverlayContent {...props} hostId={hostId} presented={presented} isSettled={isSettled} />;
};

const DEFAULT_TIP_WIDTH = 260;

/**
 * How much of a layer is outside the window, above and to the left (positive pts).
 * A layer can start above the window's top — e.g. behind the status bar on Android
 * when the app isn't edge-to-edge — while being sized from the window: it is then made
 * that much bigger, so the backdrop still reaches the window's bottom, and cards are
 * kept clear of the hidden part.
 */
const hiddenPart = (origin: { x: number; y: number } | null) => ({
  x: Math.max(0, -(origin?.x ?? 0)),
  y: Math.max(0, -(origin?.y ?? 0)),
});

/**
 * Top / bottom safe area of the window, for keeping cards clear of the status bar,
 * notch or Dynamic Island. The app's own insets when given; otherwise an estimate
 * (React Native core doesn't report them): an iPhone's status bar is up to ~54 pt with
 * a Dynamic Island, an iPad's 24. On Android, the status bar height when the app draws
 * behind it (edge-to-edge); none when the window starts below it.
 */
const safeArea = (insets: TourOverlayProps['safeAreaInsets'], hiddenTop: number) => {
  let top = insets?.top;
  if (top === undefined) {
    if (Platform.OS === 'ios') top = (Platform as { isPad?: boolean }).isPad ? 24 : 50;
    else if (Platform.OS === 'android') top = hiddenTop > 0 ? 0 : StatusBar.currentHeight ?? 0;
    else top = 0;
  }
  return { top, bottom: insets?.bottom ?? 0 };
};

/**
 * A hotspot's or Smart Tip's card beside its element. Nothing is dimmed; a tap anywhere
 * else closes it (and marks a hotspot seen), like Got it.
 */
const TipLayer = ({
  tip,
  hostId,
  renderTip,
  tooltipWidth,
  safeAreaInsets,
}: TourOverlayProps & { tip: PresentedTip; hostId?: string }) => {
  const engine = useTourEngine();
  const { screenReaderEnabled } = useContext(TourAccessibilityContext);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isHost = !!hostId;

  // Rects are window-relative: draw relative to where this layer starts.
  const layerRef = useRef<View>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const measureOrigin = useCallback(() => {
    layerRef.current?.measureInWindow((x, y) => {
      setOrigin(previous => (previous && previous.x === x && previous.y === y ? previous : { x, y }));
    });
  }, []);

  // Also measured when it appears, not only on a layout event.
  useEffect(measureOrigin, [measureOrigin]);

  useEffect(() => {
    if (screenReaderEnabled) AccessibilityInfo.announceForAccessibility(`${tip.title}. ${tip.description}`);
  }, [screenReaderEnabled, tip.id, tip.title, tip.description]);

  const props: TourTipProps = {
    id: tip.id,
    kind: tip.kind,
    title: tip.title,
    description: tip.description,
    close: () => engine.closeTip('got_it'),
  };
  const rect = origin && {
    x: tip.rect.x - origin.x,
    y: tip.rect.y - origin.y,
    width: tip.rect.width,
    height: tip.rect.height,
  };
  const hidden = hiddenPart(origin);
  const safe = safeArea(safeAreaInsets, hidden.y);

  return (
    <View
      ref={layerRef}
      testID={isHost ? 'rn-smart-tour-host-tip' : 'rn-smart-tour-tip'}
      onLayout={measureOrigin}
      pointerEvents="box-none"
      style={[
        styles.fullscreen,
        !isHost && styles.rootLayer,
        { width: screenWidth + hidden.x, height: screenHeight + hidden.y },
      ]}>
      {/* A tap anywhere else closes the tip. Not focusable: the card has its own button. */}
      <Pressable
        testID="rn-smart-tour-tip-outside"
        accessible={false}
        importantForAccessibility="no"
        style={StyleSheet.absoluteFill}
        onPress={() => engine.closeTip('outside')}
      />
      {rect ? (
        <TooltipPosition
          key={tip.id}
          rect={rect}
          position={undefined}
          tooltipWidth={tooltipWidth ?? DEFAULT_TIP_WIDTH}
          screenWidth={screenWidth}
          screenHeight={screenHeight}
          areaLeft={hidden.x}
          areaTop={hidden.y}
          safeTop={safe.top}
          safeBottom={safe.bottom}>
          {renderTip ? renderTip(props) : <DefaultTip {...props} />}
        </TooltipPosition>
      ) : null}
    </View>
  );
};

/** The built-in tip card. Pass `renderTip` to replace it. */
export const DefaultTip = ({ title, description, close }: TourTipProps) => (
  <View style={styles.card}>
    <Text style={styles.title} accessibilityRole="header">
      {title}
    </Text>
    {description ? <Text style={styles.description}>{description}</Text> : null}
    <View style={styles.actions}>
      <TouchableOpacity
        testID="rn-smart-tour-tip-got-it"
        onPress={close}
        accessibilityRole="button"
        style={[styles.actionBtn, styles.primaryBtn]}>
        <Text style={[styles.actionText, styles.primaryText]}>Got it</Text>
      </TouchableOpacity>
    </View>
  </View>
);

/** Shown while a tour is paused: lets the user pick it up again, or drop it. */
const ResumeChipHost = ({
  tourId,
  renderResumeChip,
}: {
  tourId: string;
  renderResumeChip: TourOverlayProps['renderResumeChip'];
}) => {
  const engine = useTourEngine();
  const tour = engine.getTour(tourId);
  if (!tour) return null;
  const chipProps: ResumeChipProps = {
    tour,
    resume: engine.resumeTour,
    dismiss: () => engine.stopTour(false, 'user'),
  };
  return (
    <View pointerEvents="box-none" style={styles.chipHost} testID="rn-smart-tour-resume-chip">
      {renderResumeChip ? renderResumeChip(chipProps) : <DefaultResumeChip {...chipProps} />}
    </View>
  );
};

const OverlayContent = ({
  presented,
  isSettled,
  renderTooltip,
  tooltipWidth = DEFAULT_TOOLTIP_WIDTH,
  backdropColor = DEFAULT_BACKDROP_COLOR,
  supportedOrientations = ALL_ORIENTATIONS,
  presentation = 'root',
  highlightColor = DEFAULT_HIGHLIGHT_COLOR,
  getStepAnnouncement = defaultStepAnnouncement,
  safeAreaInsets,
  hostId,
}: TourOverlayProps & { presented: PresentedStep; isSettled: boolean; hostId?: string }) => {
  const engine = useTourEngine();
  const { screenReaderEnabled, reduceMotion } = useContext(TourAccessibilityContext);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  // A host draws in the popup it sits in, like the root layer draws over the app.
  const isHost = !!hostId;
  const isRoot = isHost || presentation === 'root';

  // Target rects are window-relative. A Modal starts at the window's origin; the root
  // layer measures where it starts (normally also the origin) and draws relative to that.
  const layerRef = useRef<View>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(isRoot ? null : { x: 0, y: 0 });
  const measureOrigin = useCallback(() => {
    layerRef.current?.measureInWindow((x, y) => {
      setOrigin(previous => (previous && previous.x === x && previous.y === y ? previous : { x, y }));
    });
  }, []);

  // Fades in once positioned; moving between steps does not fade again.
  // Not using Modal's animationType: its fade-out would leave the old step drawn over
  // a screen that is already navigating away.
  const opacity = useRef(new Animated.Value(0)).current;
  const isPositioned = origin !== null;
  useEffect(() => {
    if (!isPositioned) return;
    if (reduceMotion) {
      opacity.setValue(1);
      return;
    }
    Animated.timing(opacity, { toValue: 1, duration: FADE_IN_MS, useNativeDriver: true }).start();
  }, [opacity, isPositioned, reduceMotion]);

  // The root layer has no Modal onRequestClose: the Android back button dismisses the tour, like "Skip".
  // (Inside a host, the popup's own Modal handles the back button: the popup closes, and the step
  // reacts to its target going away like any other missing target.)
  // Android asks the most recently added listener first, so subscribe again on every step: a
  // screen that added its own listener meanwhile (e.g. it mounted in a step's beforeEnter) can't
  // take the press and leave the tour drawn over a screen that changed.
  const { tourId: shownTourId, stepIndex: shownStepIndex } = presented;
  useEffect(() => {
    if (!isRoot || isHost) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      engine.stopTour(true, 'back_button');
      return true;
    });
    return () => subscription.remove();
  }, [engine, isRoot, isHost, shownTourId, shownStepIndex]);

  // Screen readers: say each step once it is in place (not again on re-measures). The text
  // comes from this render's card props, set below.
  const announcement = useRef<string | null>(null);
  useEffect(() => {
    if (!screenReaderEnabled || !isSettled || !announcement.current) return;
    AccessibilityInfo.announceForAccessibility(announcement.current);
  }, [screenReaderEnabled, isSettled, shownTourId, shownStepIndex]);

  const activeTour = engine.getTour(presented.tourId);
  const step = activeTour?.steps[presented.stepIndex];
  if (!activeTour || !step) return null;

  // Position among the shown steps (steps whose `when` is false don't count).
  const shownSteps = engine.getShownStepIndexes(presented.tourId);
  const shownIndex = Math.max(0, shownSteps.indexOf(presented.stepIndex));
  const stepCount = shownSteps.length || activeTour.steps.length;

  // Action and fill-in steps let taps through to their target. Not possible from
  // inside presentation="modal" (it covers the app), so there they fall back to Next.
  const advanceOn = step.advanceOn ?? 'next';
  const tapsThrough = isRoot && !!presented.rect && (advanceOn === 'press' || !!step.interactive);
  const isActionStep = (tapsThrough && advanceOn === 'press') || typeof advanceOn === 'object';

  const tooltipProps: TourTooltipProps = {
    tour: activeTour,
    step,
    stepIndex: shownIndex,
    stepCount,
    isFirstStep: shownIndex === 0,
    isLastStep: shownIndex === stepCount - 1,
    canGoBack: shownIndex > 0 && engine.canGoBack(),
    isActionStep,
    isInteractive: tapsThrough && advanceOn !== 'press',
    isCentered: !presented.rect,
    // Ignore taps while moving between steps, so one tap never advances twice.
    next: () => {
      if (isSettled) engine.nextStep();
    },
    prev: () => {
      if (isSettled) engine.prevStep();
    },
    skip: () => engine.stopTour(true, 'user'),
  };
  try {
    announcement.current = screenReaderEnabled ? getStepAnnouncement(tooltipProps) : null;
  } catch (e) {
    console.error('[rn-smart-tour] getStepAnnouncement failed', e);
    announcement.current = null;
  }

  const backdrop = [styles.backdrop, { backgroundColor: backdropColor }];
  const rect = presented.rect && {
    x: presented.rect.x - (origin?.x ?? 0),
    y: presented.rect.y - (origin?.y ?? 0),
    width: presented.rect.width,
    height: presented.rect.height,
  };
  const hidden = hiddenPart(origin);
  const safe = safeArea(safeAreaInsets, hidden.y);

  const layer = (
    // Sized explicitly from the window rather than absoluteFill: on the New Architecture a
    // Modal's content container does not reliably fill the screen, which hid the bottom
    // backdrop and every tooltip positioned with `bottom` (position: 'top').
    // box-none: only the backdrop pieces and the card take touches, so the cutout can
    // let them through to the app.
    <Animated.View
      ref={layerRef}
      testID={isHost ? 'rn-smart-tour-host-overlay' : 'rn-smart-tour-overlay'}
      onLayout={isRoot ? measureOrigin : undefined}
      accessibilityViewIsModal
      pointerEvents="box-none"
      style={[
        styles.fullscreen,
        isRoot && styles.rootLayer,
        { width: screenWidth + hidden.x, height: screenHeight + hidden.y, opacity },
      ]}>
      {rect ? (
        <>
          {/* Top backdrop */}
          <View style={[backdrop, { top: 0, left: 0, right: 0, height: Math.max(0, rect.y) }]} />
          {/* Bottom backdrop */}
          <View style={[backdrop, { top: rect.y + rect.height, left: 0, right: 0, bottom: 0 }]} />
          {/* Left backdrop */}
          <View
            style={[backdrop, { top: rect.y, left: 0, width: Math.max(0, rect.x), height: rect.height }]}
          />
          {/* Right backdrop */}
          <View
            style={[backdrop, { top: rect.y, left: rect.x + rect.width, right: 0, height: rect.height }]}
          />

          {tapsThrough ? (
            // The target stays tappable; a ring shows the user where to tap.
            <View
              pointerEvents="none"
              testID="rn-smart-tour-action-ring"
              style={[
                styles.actionRing,
                {
                  borderColor: highlightColor,
                  top: rect.y - ACTION_RING_INSET,
                  left: rect.x - ACTION_RING_INSET,
                  width: rect.width + ACTION_RING_INSET * 2,
                  height: rect.height + ACTION_RING_INSET * 2,
                },
              ]}
            />
          ) : (
            // Blocks taps on the highlighted element: the card's buttons move the tour.
            <View
              testID="rn-smart-tour-cutout-blocker"
              style={[
                styles.cutoutBlocker,
                { top: rect.y, left: rect.x, width: rect.width, height: rect.height },
              ]}
            />
          )}
        </>
      ) : (
        // A centred step: dim the whole screen.
        <View style={[backdrop, { top: 0, left: 0, right: 0, bottom: 0 }]} />
      )}

      {/* Remounted per step so each card is measured before it is shown. */}
      <TooltipPosition
        key={`${presented.tourId}:${presented.stepIndex}`}
        rect={rect}
        position={step.position}
        tooltipWidth={tooltipWidth}
        screenWidth={screenWidth}
        screenHeight={screenHeight}
        areaLeft={hidden.x}
        areaTop={hidden.y}
        safeTop={safe.top}
        safeBottom={safe.bottom}>
        {renderTooltip ? renderTooltip(tooltipProps) : <DefaultTooltip {...tooltipProps} />}
      </TooltipPosition>
    </Animated.View>
  );

  if (isRoot) return layer;

  return (
    // onRequestClose: the Android back button dismisses the tour, like "Skip".
    <Modal
      transparent
      visible
      animationType="none"
      supportedOrientations={supportedOrientations}
      onRequestClose={() => engine.stopTour(true, 'back_button')}>
      {layer}
    </Modal>
  );
};

/** Places the card beside the target once its height is known (hidden until then). */
const TooltipPosition = ({
  rect,
  position,
  tooltipWidth,
  screenWidth,
  screenHeight,
  areaLeft,
  areaTop,
  safeTop,
  safeBottom,
  children,
}: {
  rect: PresentedStep['rect'];
  position: TourTooltipProps['step']['position'];
  tooltipWidth: number;
  screenWidth: number;
  screenHeight: number;
  areaLeft: number;
  areaTop: number;
  safeTop: number;
  safeBottom: number;
  children: React.ReactNode;
}) => {
  const [cardHeight, setCardHeight] = useState<number | null>(null);
  const placement = placeTooltip({
    rect,
    cardHeight: cardHeight ?? 0,
    screenWidth,
    screenHeight,
    position,
    width: tooltipWidth,
    areaLeft,
    areaTop,
    safeTop,
    safeBottom,
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const measured = e.nativeEvent.layout.height;
    setCardHeight(previous => (previous !== null && Math.abs(previous - measured) < 1 ? previous : measured));
  };

  return (
    <View
      testID="rn-smart-tour-tooltip"
      onLayout={onLayout}
      style={[styles.tooltipPosition, placement, { opacity: cardHeight === null ? 0 : 1 }]}>
      {children}
    </View>
  );
};

/** The built-in card. Pass `renderTooltip` to replace it. */
export const DefaultTooltip = (props: TourTooltipProps) => {
  const { tour, step, stepIndex, stepCount, canGoBack, isLastStep, isActionStep, next, prev, skip } = props;
  const hint = actionHint(props);
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {step.title}
      </Text>
      <Text style={styles.description}>{step.description}</Text>
      {hint ? <Text style={styles.actionHint}>{hint}</Text> : null}

      {/* Step indicator */}
      {stepCount > 1 && (
        <Text style={styles.stepIndicator} accessibilityLabel={`Step ${stepIndex + 1} of ${stepCount}`}>
          {stepIndex + 1} / {stepCount}
        </Text>
      )}

      <View style={styles.actions}>
        {(!isLastStep || isActionStep) && (
          <TouchableOpacity
            testID="rn-smart-tour-skip"
            onPress={skip}
            accessibilityRole="button"
            accessibilityHint={tour.kind === 'walkthrough' ? 'Ends this guide' : 'Ends the tour'}
            style={styles.actionBtn}>
            <Text style={styles.actionText}>{tour.kind === 'walkthrough' ? 'Exit' : 'Skip'}</Text>
          </TouchableOpacity>
        )}

        {canGoBack && (
          <TouchableOpacity
            testID="rn-smart-tour-back"
            onPress={prev}
            accessibilityRole="button"
            style={styles.actionBtn}>
            <Text style={styles.actionText}>Back</Text>
          </TouchableOpacity>
        )}

        {/* An action step moves on when the user does the action, not with a button. */}
        {!isActionStep && (
          <TouchableOpacity
            testID="rn-smart-tour-next"
            onPress={next}
            accessibilityRole="button"
            style={[styles.actionBtn, styles.primaryBtn]}>
            <Text style={[styles.actionText, styles.primaryText]}>{isLastStep ? 'Finish' : 'Next'}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

/** The built-in resume chip. Pass `renderResumeChip` to replace it. */
export const DefaultResumeChip = ({ tour, resume, dismiss }: ResumeChipProps) => (
  <View style={styles.chip}>
    <TouchableOpacity
      testID="rn-smart-tour-resume"
      onPress={resume}
      accessibilityRole="button"
      style={styles.chipResume}>
      <Text style={styles.chipText} numberOfLines={1}>
        Resume: {tour.title ?? 'tour'}
      </Text>
    </TouchableOpacity>
    <TouchableOpacity
      testID="rn-smart-tour-resume-dismiss"
      onPress={dismiss}
      accessibilityRole="button"
      accessibilityLabel="Dismiss"
      accessibilityHint={`Ends ${tour.title ?? 'the tour'}`}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={styles.chipDismiss}>
      <Text style={styles.chipText}>✕</Text>
    </TouchableOpacity>
  </View>
);

const styles = StyleSheet.create({
  fullscreen: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  rootLayer: {
    // Above the app's other root-level views (and their Android elevation).
    zIndex: 10000,
    elevation: 10000,
  },
  backdrop: {
    position: 'absolute',
  },
  tooltipPosition: {
    position: 'absolute',
  },
  cutoutBlocker: {
    position: 'absolute',
  },
  actionRing: {
    position: 'absolute',
    borderWidth: 2,
    borderRadius: 6,
  },
  actionHint: {
    fontSize: 13,
    color: '#007AFF',
    marginBottom: 8,
  },
  chipHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 32,
    alignItems: 'center',
    zIndex: 10000,
    elevation: 10000,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1F2933',
    borderRadius: 999,
    paddingLeft: 16,
    paddingRight: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 6,
  },
  chipResume: {
    paddingVertical: 10,
  },
  chipDismiss: {
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  chipText: {
    color: 'white',
    fontWeight: '600',
  },
  card: {
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  title: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
    color: '#333',
  },
  description: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  stepIndicator: {
    fontSize: 12,
    color: '#999',
    textAlign: 'right',
    marginBottom: 8,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 10,
  },
  actionBtn: {
    paddingHorizontal: 15,
    paddingVertical: 8,
    marginLeft: 10,
    borderRadius: 4,
  },
  primaryBtn: {
    backgroundColor: '#007AFF',
  },
  actionText: {
    color: '#666',
    fontWeight: '600',
  },
  primaryText: {
    color: 'white',
    fontWeight: '600',
  },
});
