import { Dimensions, Platform, StyleSheet, Text, View } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { TourProvider, TourTarget, useTour } from '../index';
import type { Tour, TourApi, TourProviderProps } from '../index';

/**
 * Cards keep clear of the status bar / Dynamic Island: the app's safe-area insets when
 * passed, otherwise an estimate (iPhone 50 pt, iPad 24).
 */

const WINDOW = { width: 402, height: 874, scale: 3, fontScale: 1 };
const CARD_HEIGHT = 166;
// A tall target with more room above it than below: the card fits neither way and is
// pushed to the top of the screen, where the status bar is.
const TARGET = { x: 20, y: 150, width: 362, height: 700 };

let api: TourApi;
const Probe = () => {
  api = useTour();
  return null;
};
const TOURS: Record<string, Tour> = {
  t: { id: 't', steps: [{ targetId: 'tall', title: 'Tall', description: '', position: 'top' }] },
};

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Dimensions, 'get').mockReturnValue(WINDOW);
  jest.spyOn(View.prototype as any, 'measureInWindow').mockImplementation(function (this: any, cb: any) {
    if (this?.props?.testID === 'rn-smart-tour-overlay') cb(0, 0, WINDOW.width, WINDOW.height);
    else cb(TARGET.x, TARGET.y, TARGET.width, TARGET.height);
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const cardTop = async (props: Partial<TourProviderProps> = {}) => {
  const view = render(
    <TourProvider tours={TOURS} {...(props as any)}>
      <TourTarget name="tall">
        <Text>Tall</Text>
      </TourTarget>
      <Probe />
    </TourProvider>,
  );
  act(() => api.startTour('t'));
  await advance(600);
  await act(async () => {
    screen.getByTestId('rn-smart-tour-overlay').props.onLayout?.({ nativeEvent: { layout: {} } });
    screen
      .getByTestId('rn-smart-tour-tooltip')
      .props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 280, height: CARD_HEIGHT } } });
  });
  const top = StyleSheet.flatten(screen.getByTestId('rn-smart-tour-tooltip').props.style).top;
  view.unmount();
  return top;
};

it('iPhone without insets: clear of a 50 pt status bar estimate', async () => {
  expect(Platform.OS).toBe('ios');
  expect(await cardTop()).toBe(50 + 8);
});

it('iPad without insets: clear of its 24 pt status bar', async () => {
  jest.spyOn(Platform as any, 'isPad', 'get').mockReturnValue(true);
  expect(await cardTop()).toBe(24 + 8);
});

it("the app's own insets win (e.g. useSafeAreaInsets())", async () => {
  expect(await cardTop({ safeAreaInsets: { top: 59, bottom: 34 } })).toBe(59 + 8);
  expect(await cardTop({ safeAreaInsets: { top: 0 } })).toBe(16);
});
