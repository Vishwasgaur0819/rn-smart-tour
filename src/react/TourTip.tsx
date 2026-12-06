import React, { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Insets, StyleProp, ViewProps, ViewStyle } from 'react-native';
import { hotspotSeenKey } from '../core/TourEngine';
import type { TargetHandle, TourEngineState } from '../core/TourEngine';
import {
  TourAccessibilityContext,
  TourEngineContext,
  TourHostContext,
  TourOverlayConfigContext,
  TourScopeContext,
  TourScrollableContext,
} from './context';
import { useTourState } from './hooks';

const DEFAULT_HOTSPOT_COLOR = '#2563EB';
const DOT = 10;
const PULSE_MS = 1200;
/** Around the 20 pt dot area: 44 × 44 pt in all, the platforms' minimum touch target. */
const DEFAULT_HOTSPOT_HIT_SLOP = 12;

/** Closes this element's tip if it is open when the element unmounts (so no tip floats over nothing). */
function useCloseTipOnUnmount(id: string) {
  const engine = useContext(TourEngineContext);
  useEffect(
    () => () => {
      if (engine?.getState().tip?.id === id) engine.closeTip('target_gone');
    },
    [engine, id],
  );
}

/** The handle a tip is measured with: the element, and the scope / scroll containers / popup it is in. */
function useTipHandle(ref: React.RefObject<View>): TargetHandle {
  const scope = useContext(TourScopeContext);
  const scrollable = useContext(TourScrollableContext);
  const host = useContext(TourHostContext);
  return useMemo(() => ({ ref, scope, scrollable, host }), [ref, scope, scrollable, host]);
}

/** `hitSlop` is the dot's touch area (not the wrapper View's). */
export interface TourHotspotProps extends Omit<ViewProps, 'hitSlop'> {
  /** Unique: the hotspot is shown until this user opens it once. */
  id: string;
  title: string;
  description: string;
  /** Raise to show the hotspot again to users who opened an older one. Default 1. */
  version?: number;
  /** Corner of the element where the dot sits. Default 'top-right'. */
  placement?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
  /**
   * Keep the dot inside the element's corner. By default it sits centred on the corner,
   * half outside, like a badge, so it never covers the element's label; use `inside`
   * when a parent clips what overflows it.
   */
  inside?: boolean;
  /** Show the hotspot only while true (e.g. a feature flag). Default true. */
  enabled?: boolean;
  /**
   * Extra touch area around the dot, in pt (a number for every side, or per side).
   * Default 12: a 44 × 44 pt target. Lower it where the dot sits next to other
   * buttons, so a tap meant for them doesn't open the tip.
   */
  hitSlop?: number | Insets;
  children?: React.ReactNode;
}

/**
 * A pulsing dot on an element, for "something new here". Nothing is dimmed or blocked.
 * Tapping the dot shows a short tip beside the element; once the tip is closed the
 * hotspot is marked seen for this user and never shows again (until its `version` is
 * raised). Hidden while a tour is running.
 *
 * ```tsx
 * <TourHotspot id="mtp-copy-day" title="Copy a day" description="Copy a day's plan to another date.">
 *   <CopyDayButton />
 * </TourHotspot>
 * ```
 */
export const TourHotspot: React.FC<TourHotspotProps> = ({
  id,
  title,
  description,
  version,
  placement = 'top-right',
  inside = false,
  enabled = true,
  hitSlop = DEFAULT_HOTSPOT_HIT_SLOP,
  children,
  ...props
}) => {
  const engine = useContext(TourEngineContext);
  const ref = useRef<View>(null);
  const handle = useTipHandle(ref);
  const key = hotspotSeenKey(id, version);
  const selectShow = useCallback(
    (state: TourEngineState) => ({
      show: state.storageReady && !state.seen[key] && !state.tourId,
      open: state.tip?.id === id,
    }),
    [key, id],
  );
  const { show, open } = useTourState(selectShow);
  useCloseTipOnUnmount(id);
  const visible = !!engine && enabled && show;

  const onPress = () => engine?.openTip({ id, kind: 'hotspot', title, description, version }, handle);

  return (
    <View {...props} ref={ref} collapsable={false}>
      {children}
      {visible ? (
        <HotspotDot
          placement={placement}
          inside={inside}
          hitSlop={hitSlop}
          title={title}
          pulsing={!open}
          onPress={onPress}
          testID={`rn-smart-tour-hotspot-${id}`}
        />
      ) : null}
    </View>
  );
};

const HotspotDot = ({
  placement,
  inside,
  hitSlop,
  title,
  pulsing,
  onPress,
  testID,
}: {
  placement: NonNullable<TourHotspotProps['placement']>;
  inside: boolean;
  hitSlop: number | Insets;
  title: string;
  pulsing: boolean;
  onPress: () => void;
  testID: string;
}) => {
  const { hotspotColor = DEFAULT_HOTSPOT_COLOR } = useContext(TourOverlayConfigContext);
  const { reduceMotion } = useContext(TourAccessibilityContext);
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!pulsing || reduceMotion) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: PULSE_MS, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, pulsing, reduceMotion]);

  // Centred on the corner (half outside), or just inside it.
  const edge = inside ? 2 : -DOT;
  const corner: StyleProp<ViewStyle> = {
    top: placement.startsWith('top') ? edge : undefined,
    bottom: placement.startsWith('bottom') ? edge : undefined,
    right: placement.endsWith('right') ? edge : undefined,
    left: placement.endsWith('left') ? edge : undefined,
  };

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={`New: ${title}`}
      accessibilityHint="Shows a tip"
      style={[styles.dotArea, corner]}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pulse,
          {
            backgroundColor: hotspotColor,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
          },
        ]}
      />
      {/* A ring in the dot's colour around a white border: visible on any background,
          including an element of the same colour. */}
      <View pointerEvents="none" style={[styles.ring, { borderColor: hotspotColor }]}>
        <View style={[styles.dot, { backgroundColor: hotspotColor }]} />
      </View>
    </Pressable>
  );
};

export interface TourSmartTipProps {
  /** Identifies the tip (analytics). */
  id: string;
  title: string;
  description: string;
  /** Your own icon; by default a small circled "i". */
  children?: React.ReactNode;
  /** Size of the default icon. Default 18. */
  size?: number;
  /** Colour of the default icon. Default: the provider's `hotspotColor`. */
  color?: string;
  /** Default: `Help: <title>`. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A small "i" next to a field or label that shows a short tip when tapped. Always there
 * for anyone who wants it (never marked seen).
 *
 * ```tsx
 * <Text>Remark</Text>
 * <TourSmartTip id="leave-remark" title="Remark" description="Why your manager needs this." />
 * ```
 */
export const TourSmartTip: React.FC<TourSmartTipProps> = ({
  id,
  title,
  description,
  children,
  size = 18,
  color,
  accessibilityLabel,
  style,
  testID,
}) => {
  const engine = useContext(TourEngineContext);
  const { hotspotColor = DEFAULT_HOTSPOT_COLOR } = useContext(TourOverlayConfigContext);
  const ref = useRef<View>(null);
  const handle = useTipHandle(ref);
  const tint = color ?? hotspotColor;
  useCloseTipOnUnmount(id);

  return (
    <View ref={ref} collapsable={false} style={style}>
      <Pressable
        testID={testID ?? `rn-smart-tour-smart-tip-${id}`}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? `Help: ${title}`}
        onPress={() => engine?.openTip({ id, kind: 'smartTip', title, description }, handle)}>
        {children ?? (
          <View
            style={[styles.info, { width: size, height: size, borderRadius: size / 2, borderColor: tint }]}>
            <Text style={[styles.infoText, { color: tint, fontSize: size * 0.62 }]}>i</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  dotArea: {
    position: 'absolute',
    width: DOT * 2,
    height: DOT * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulse: {
    position: 'absolute',
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
  },
  ring: {
    width: DOT + 4,
    height: DOT + 4,
    borderRadius: (DOT + 4) / 2,
    borderWidth: 1,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: DOT - 1,
    height: DOT - 1,
    borderRadius: (DOT - 1) / 2,
  },
  info: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoText: {
    fontWeight: '700',
    fontStyle: 'italic',
  },
});
