import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

type Setting = 'screenReaderChanged' | 'reduceMotionChanged';

/**
 * A system accessibility setting, kept up to date. False until known (and where the
 * platform can't tell). Tolerates `AccessibilityInfo` calls that return nothing
 * (older React Native versions, test mocks).
 */
function useAccessibilitySetting(event: Setting, read: () => Promise<boolean> | undefined): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.resolve(read())
      .then(value => {
        if (active) setEnabled(!!value);
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener?.(event, (value: boolean) => setEnabled(!!value));
    return () => {
      active = false;
      subscription?.remove?.();
    };
    // `read` is a static AccessibilityInfo method.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);

  return enabled;
}

/** VoiceOver / TalkBack is on. */
export const useScreenReaderEnabled = () =>
  useAccessibilitySetting('screenReaderChanged', () => AccessibilityInfo.isScreenReaderEnabled?.());

/** The user asked for less motion (iOS Reduce Motion, Android "Remove animations"). */
export const useReduceMotionEnabled = () =>
  useAccessibilitySetting('reduceMotionChanged', () => AccessibilityInfo.isReduceMotionEnabled?.());
