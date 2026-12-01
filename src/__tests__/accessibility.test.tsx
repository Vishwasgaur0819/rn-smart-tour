import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createTourController, defaultStepAnnouncement, TourProvider, TourTarget, useTour } from '../index';
import type { Tour, TourApi, TourTooltipProps } from '../index';
import { TourEngine } from '../core/TourEngine';

const a11y = AccessibilityInfo as unknown as Record<string, jest.Mock>;
let a11yListeners: Record<string, (value: boolean) => void>;

let api: TourApi;
const Probe = () => {
  api = useTour();
  return null;
};

const TOURS: Record<string, Tour> = {
  t: {
    id: 't',
    steps: [
      { targetId: 'a', title: 'Orders', description: 'Your orders for today' },
      { targetId: 'b', title: 'Sync', description: 'Sends your work', advanceOn: 'press' },
    ],
  },
};

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

const renderTour = (props: Partial<React.ComponentProps<typeof TourProvider>> = {}) =>
  render(
    <TourProvider tours={TOURS} {...(props as any)}>
      <TourTarget name="a" testID="target-a">
        <Text>A</Text>
      </TourTarget>
      <TourTarget name="b">
        <Text>B</Text>
      </TourTarget>
      <Probe />
    </TourProvider>,
  );

/** The root layer reports its layout, so it measures where it starts and fades in. */
const positionOverlay = () =>
  fireEvent(screen.getByTestId('rn-smart-tour-overlay'), 'layout', { nativeEvent: { layout: {} } });

const settings = ({ screenReader = false, reduceMotion = false } = {}) => {
  a11y.isScreenReaderEnabled.mockResolvedValue(screenReader);
  a11y.isReduceMotionEnabled.mockResolvedValue(reduceMotion);
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(View.prototype as any, 'measureInWindow').mockImplementation((cb: any) => cb(10, 20, 100, 40));
  a11yListeners = {};
  a11y.announceForAccessibility.mockClear();
  a11y.addEventListener.mockImplementation((event: string, listener: (value: boolean) => void) => {
    a11yListeners[event] = listener;
    return { remove: jest.fn() };
  });
  settings();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('screen reader announcements', () => {
  it('announces each step once it is in place, once per step', async () => {
    settings({ screenReader: true });
    renderTour();
    await advance(0);
    act(() => api.startTour('t'));
    await advance(500);

    expect(a11y.announceForAccessibility).toHaveBeenCalledTimes(1);
    expect(a11y.announceForAccessibility).toHaveBeenLastCalledWith(
      'Orders. Your orders for today. Step 1 of 2.',
    );

    // A re-measure (layout, rotation…) doesn't repeat it.
    fireEvent(screen.getByTestId('target-a'), 'layout', { nativeEvent: { layout: {} } });
    await advance(500);
    expect(a11y.announceForAccessibility).toHaveBeenCalledTimes(1);

    act(() => api.nextStep());
    await advance(500);
    expect(a11y.announceForAccessibility).toHaveBeenCalledTimes(2);
    expect(a11y.announceForAccessibility).toHaveBeenLastCalledWith(
      'Sync. Sends your work. Tap the highlighted item to continue. Step 2 of 2.',
    );
  });

  it('says nothing while no screen reader is on', async () => {
    renderTour();
    await advance(0);
    act(() => api.startTour('t'));
    await advance(500);
    expect(a11y.announceForAccessibility).not.toHaveBeenCalled();
  });

  it('announces the current step when a screen reader is turned on mid-tour', async () => {
    renderTour();
    await advance(0);
    act(() => api.startTour('t'));
    await advance(500);

    act(() => a11yListeners.screenReaderChanged(true));
    await advance(0);
    expect(a11y.announceForAccessibility).toHaveBeenCalledWith('Orders. Your orders for today. Step 1 of 2.');
  });

  it('uses getStepAnnouncement (e.g. a translation), and null says nothing', async () => {
    settings({ screenReader: true });
    const getStepAnnouncement = jest.fn((props: TourTooltipProps) =>
      props.stepIndex === 0 ? `Étape 1 : ${props.step.title}` : null,
    );
    renderTour({ getStepAnnouncement });
    await advance(0);
    act(() => api.startTour('t'));
    await advance(500);
    act(() => api.nextStep());
    await advance(500);

    expect(a11y.announceForAccessibility).toHaveBeenCalledTimes(1);
    expect(a11y.announceForAccessibility).toHaveBeenCalledWith('Étape 1 : Orders');
  });

  it('a getStepAnnouncement that throws is logged and the tour carries on', async () => {
    settings({ screenReader: true });
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    renderTour({
      getStepAnnouncement: () => {
        throw new Error('missing translation');
      },
    });
    await advance(0);
    act(() => api.startTour('t'));
    await advance(500);

    expect(api.status).toBe('active');
    expect(error).toHaveBeenCalledWith('[rn-smart-tour] getStepAnnouncement failed', expect.any(Error));
  });

  it('defaultStepAnnouncement leaves out the position of a one-step tour and keeps existing punctuation', () => {
    const props = {
      step: { title: 'Welcome!', description: 'Have a look around' },
      stepIndex: 0,
      stepCount: 1,
      isActionStep: false,
      isInteractive: false,
    } as TourTooltipProps;
    expect(defaultStepAnnouncement(props)).toBe('Welcome! Have a look around.');
  });
});

describe('built-in card for screen readers', () => {
  it('marks the title as a heading, the buttons as buttons and reads the position in words', async () => {
    renderTour();
    await advance(0);
    act(() => api.startTour('t'));
    await advance(500);

    expect(screen.getByRole('header', { name: 'Orders' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
    expect(screen.getByLabelText('Step 1 of 2')).toBeTruthy();
  });
});

describe('reduce motion', () => {
  it('shows the overlay without fading it in', async () => {
    settings({ reduceMotion: true });
    const timing = jest.spyOn(Animated, 'timing');
    renderTour();
    await advance(0);
    act(() => api.startTour('t'));
    await advance(500);
    positionOverlay();
    await advance(0);

    expect(api.status).toBe('active');
    expect(timing).not.toHaveBeenCalled();
    expect(StyleSheet.flatten(screen.getByTestId('rn-smart-tour-overlay').props.style).opacity).toBe(1);
  });

  it('fades the overlay in otherwise', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    renderTour();
    await advance(0);
    act(() => api.startTour('t'));
    await advance(500);
    expect(timing).not.toHaveBeenCalled(); // waits until the layer knows where it starts
    positionOverlay();
    await advance(0);

    expect(timing).toHaveBeenCalledTimes(1);
  });

  it('the provider tells the engine, which then scrolls without animating', async () => {
    settings({ reduceMotion: true });
    const controller = createTourController({ tours: TOURS });
    const setOptions = jest.spyOn(controller as TourEngine, 'setOptions');
    render(
      <TourProvider controller={controller}>
        <Probe />
      </TourProvider>,
    );
    await advance(0);
    expect(setOptions).toHaveBeenCalledWith({ reduceMotion: true });

    act(() => a11yListeners.reduceMotionChanged(false));
    expect(setOptions).toHaveBeenLastCalledWith({ reduceMotion: false });
  });

  it('scrolls targets into view and to list items without animating', async () => {
    const engine = new TourEngine({
      tours: {
        t: {
          id: 't',
          steps: [{ targetId: 'far', title: '', description: '', scrollToIndex: { list: 'l', index: 30 } }],
        },
      },
      reduceMotion: true,
    });
    const list = { scrollToIndex: jest.fn() };
    engine.registerList('l', { ref: { current: list }, horizontal: false });
    engine.startTour('t');
    await advance(0);
    expect(list.scrollToIndex).toHaveBeenCalledWith({ index: 30, animated: false, viewPosition: 0.5 });

    // The item renders off screen: it is scrolled into view, instantly.
    let offset = 0;
    const scrollView = {
      scrollTo: jest.fn(({ y }: { y: number }) => (offset = y)),
      getInnerViewRef: () => ({}),
      getNativeScrollRef: () => ({ measureInWindow: (cb: any) => cb(0, 0, 400, 500) }),
    };
    const item = {
      measureInWindow: (cb: any) => cb(0, 900 - offset, 400, 50),
      measureLayout: (_: any, ok: any) => ok(0, 900, 400, 50),
    };
    engine.registerTarget('far', {
      ref: { current: item },
      scope: null,
      scrollable: { ref: { current: scrollView }, horizontal: false },
    });
    await advance(200);
    expect(scrollView.scrollTo).toHaveBeenCalledWith({ y: 675, animated: false });
    expect(engine.getState().presented?.rect?.y).toBe(225);
    engine.dispose();
  });
});
