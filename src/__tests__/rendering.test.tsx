import { Profiler } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { TourProvider, TourScope, TourTarget, useTour, useTourState } from '../index';
import type { Tour, TourApi } from '../index';

/**
 * A running tour must not re-render the app: only the overlay and components that
 * subscribe to tour state render. Counts renders of plain app components through a
 * whole tour (start, measuring, re-measuring, steps, pause, finish).
 */

const renders: Record<string, number> = {};
const count = (name: string) => {
  renders[name] = (renders[name] ?? 0) + 1;
};

const AppScreen = () => {
  count('screen');
  return <Text>Screen</Text>;
};
const TargetContent = ({ name }: { name: string }) => {
  count(`target:${name}`);
  return <Text>{name}</Text>;
};

let api: TourApi;
/** Uses useTour: re-renders when the tour, step or status changes, not on measurements. */
const TourControls = () => {
  count('useTour');
  api = useTour();
  return null;
};
/** Subscribes to one unrelated slice of tour state. */
const SeenBadge = () => {
  count('seenBadge');
  const seenIntro = useTourState(state => !!state.seen.intro);
  return <Text>{seenIntro ? 'seen' : 'new'}</Text>;
};

const TOURS: Record<string, Tour> = {
  t: {
    id: 't',
    kind: 'walkthrough',
    steps: [
      { targetId: 'a', title: 'A', description: '' },
      { targetId: 'b', title: 'B', description: '' },
      { title: 'Done', description: '' },
    ],
  },
};

let rect = { x: 10, y: 20, width: 100, height: 40 };

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  Object.keys(renders).forEach(key => delete renders[key]);
  appCommits = 0;
  rect = { x: 10, y: 20, width: 100, height: 40 };
  jest
    .spyOn(View.prototype as any, 'measureInWindow')
    .mockImplementation((cb: any) => cb(rect.x, rect.y, rect.width, rect.height));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Commits inside the app subtree, including the library's TourScope / TourTarget wrappers. */
let appCommits = 0;

const renderApp = () =>
  render(
    <TourProvider tours={TOURS}>
      <Profiler id="app" onRender={() => appCommits++}>
        <TourScope>
          <AppScreen />
          <TourTarget name="a" testID="target-a">
            <TargetContent name="a" />
          </TourTarget>
          <TourTarget name="b">
            <TargetContent name="b" />
          </TourTarget>
        </TourScope>
      </Profiler>
      <SeenBadge />
      <TourControls />
    </TourProvider>,
  );

it('runs a whole tour without re-rendering the app or its targets', async () => {
  renderApp();
  await advance(0);
  const atMount = { ...renders };
  const commitsAtMount = appCommits;

  act(() => api.startTour('t'));
  await advance(500); // step 1 measured and shown
  rect = { ...rect, y: 60 }; // the target moves (layout, rotation, keyboard…)
  fireEvent(screen.getByTestId('target-a'), 'layout', { nativeEvent: { layout: {} } });
  await advance(500);
  act(() => api.nextStep());
  await advance(500);
  act(() => api.pauseTour());
  act(() => api.resumeTour());
  await advance(500);
  act(() => api.nextStep()); // centred last step
  await advance(500);
  act(() => api.nextStep()); // finish
  await advance(500);

  expect(api.activeTour).toBeNull();
  expect(appCommits).toBe(commitsAtMount); // nothing in the app subtree, the library's wrappers included
  expect(renders.screen).toBe(atMount.screen);
  expect(renders['target:a']).toBe(atMount['target:a']);
  expect(renders['target:b']).toBe(atMount['target:b']);
});

it('a component reading one slice of tour state renders only when that slice changes', async () => {
  renderApp();
  await advance(0);
  const before = renders.seenBadge;

  act(() => api.startTour('t'));
  await advance(500);
  act(() => api.nextStep());
  await advance(500);
  expect(renders.seenBadge).toBe(before); // steps and measurements don't touch `seen`
});

it('useTour re-renders for step and status changes, not for re-measuring the shown target', async () => {
  renderApp();
  await advance(0);
  act(() => api.startTour('t'));
  await advance(500);
  const shown = renders.useTour;

  for (const y of [60, 80, 100]) {
    rect = { ...rect, y };
    fireEvent(screen.getByTestId('target-a'), 'layout', { nativeEvent: { layout: {} } });
    await advance(500);
  }

  expect(renders.useTour).toBe(shown);
});

it('a screen reader or reduce-motion change doesn’t re-render the app', async () => {
  const listeners: Record<string, (value: boolean) => void> = {};
  (AccessibilityInfo.addEventListener as jest.Mock).mockImplementation(
    (event: string, listener: (value: boolean) => void) => {
      listeners[event] = listener;
      return { remove: jest.fn() };
    },
  );
  renderApp();
  await advance(0);
  const before = { ...renders };
  const commitsBefore = appCommits;

  act(() => listeners.screenReaderChanged(true));
  act(() => listeners.reduceMotionChanged(true));
  await advance(0);

  expect(appCommits).toBe(commitsBefore);
  expect(renders.screen).toBe(before.screen);
  expect(renders['target:a']).toBe(before['target:a']);
  expect(renders.useTour).toBe(before.useTour);
});
