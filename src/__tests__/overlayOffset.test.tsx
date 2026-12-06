import { Dimensions, StyleSheet, Text, View } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { TourProvider, TourTarget, useTour } from '../index';
import type { Tour, TourApi } from '../index';

/**
 * Android without edge-to-edge (e.g. Expo Go): the overlay layer starts 24 pt above the
 * window, behind the status bar, while the window is 757 pt tall (measured on a device).
 * The backdrop must still reach the window's bottom, and the card stay below the bar.
 */

const WINDOW = { width: 393, height: 757, scale: 2.75, fontScale: 1 };
const HIDDEN = 24;
// A tall target: the card fits neither above nor below it.
const TARGET = { x: 20, y: 165, width: 353, height: 420 };
const CARD_HEIGHT = 175;

let api: TourApi;
const Probe = () => {
  api = useTour();
  return null;
};

const TOURS: Record<string, Tour> = {
  t: { id: 't', steps: [{ targetId: 'list', title: 'List', description: 'A tall list.' }] },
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
    const id = this?.props?.testID;
    if (id === 'rn-smart-tour-overlay' || id === 'rn-smart-tour-tip')
      cb(0, -HIDDEN, WINDOW.width, WINDOW.height);
    else cb(TARGET.x, TARGET.y, TARGET.width, TARGET.height);
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('covers the whole window and keeps the card below the status bar', async () => {
  render(
    <TourProvider tours={TOURS}>
      <TourTarget name="list">
        <Text>List</Text>
      </TourTarget>
      <Probe />
    </TourProvider>,
  );
  act(() => api.startTour('t'));
  await advance(600);

  // The root layer measures where it starts once it is laid out.
  await act(async () => {
    screen
      .getByTestId('rn-smart-tour-overlay')
      .props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 757 } } });
  });
  const layer = screen.getByTestId('rn-smart-tour-overlay');
  const layerStyle = StyleSheet.flatten(layer.props.style);
  expect(layerStyle.height).toBe(WINDOW.height + HIDDEN); // reaches the window's bottom

  // The card's measured height arrives by layout; then it is placed.
  const card = screen.getByTestId('rn-smart-tour-tooltip');
  await act(async () => {
    card.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 280, height: CARD_HEIGHT } } });
  });
  const cardStyle = StyleSheet.flatten(screen.getByTestId('rn-smart-tour-tooltip').props.style);
  // In the layer's coordinates the window starts at HIDDEN: 16 pt margin below that.
  expect(cardStyle.top).toBeGreaterThanOrEqual(HIDDEN + 16);
  expect(cardStyle.top + CARD_HEIGHT).toBeLessThanOrEqual(HIDDEN + WINDOW.height - 16);
});
