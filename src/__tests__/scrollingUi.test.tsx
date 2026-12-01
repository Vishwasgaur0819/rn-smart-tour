import { BackHandler, Text, View } from 'react-native';
import { act, render } from '@testing-library/react-native';
import {
  createTourController,
  TourOverlayHost,
  TourProvider,
  TourScope,
  TourScrollable,
  TourScrollView,
  TourTarget,
  useTour,
} from '../index';
import type { Tour, TourApi } from '../index';
import type { TargetHandle } from '../core/TourEngine';

// React Native's own mock: calls listeners newest first, like Android, and has mockPressBack.
jest.mock('react-native/Libraries/Utilities/BackHandler', () =>
  jest.requireActual('react-native/Libraries/Utilities/__mocks__/BackHandler'),
);

let api: TourApi;
const Probe = () => {
  api = useTour();
  return null;
};

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(View.prototype as any, 'measureInWindow').mockImplementation((cb: any) => cb(10, 20, 100, 40));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const ONE_STEP: Record<string, Tour> = {
  t: { id: 't', steps: [{ targetId: 'item', title: 'Item', description: '' }] },
};

/** Renders the tree and returns the handle the target registered with. */
const registeredHandle = (tree: (children: React.ReactNode) => React.ReactElement) => {
  const controller = createTourController({ tours: ONE_STEP });
  const register = jest.spyOn(controller as any, 'registerTarget');
  render(
    <TourProvider controller={controller}>
      {tree(
        <TourTarget name="item">
          <Text>Item</Text>
        </TourTarget>,
      )}
    </TourProvider>,
  );
  return register.mock.calls.find(([name]) => name === 'item')?.[1] as TargetHandle;
};

describe('TourScrollable wiring', () => {
  it('links a scroll container to the one around it', () => {
    const pageRef = { current: {} };
    const rowRef = { current: {} };
    const handle = registeredHandle(children => (
      <TourScrollable scrollRef={pageRef}>
        <TourScrollable scrollRef={rowRef} horizontal>
          {children}
        </TourScrollable>
      </TourScrollable>
    ));

    expect(handle.scrollable?.ref).toBe(rowRef);
    expect(handle.scrollable?.horizontal).toBe(true);
    expect(handle.scrollable?.parent?.ref).toBe(pageRef);
    expect(handle.scrollable?.parent?.parent).toBeNull();
  });

  it('a popup’s targets don’t use the scroll container its JSX sits in', () => {
    const pageRef = { current: {} };
    const handle = registeredHandle(children => (
      <TourScrollable scrollRef={pageRef}>
        <TourOverlayHost>{children}</TourOverlayHost>
      </TourScrollable>
    ));

    expect(handle.scrollable).toBeNull();
  });

  it('a named list is scrolled to a step’s item once its screen is ready', async () => {
    const tours: Record<string, Tour> = {
      t: {
        id: 't',
        steps: [
          {
            targetId: 'customer.40',
            title: 'Customer',
            description: '',
            scrollToIndex: { list: 'customers', index: 40 },
          },
        ],
      },
    };
    const listRef = { current: { scrollToIndex: jest.fn() } };
    const tree = (active: boolean) => (
      <TourProvider tours={tours}>
        <TourScope active={active}>
          <TourScrollable scrollRef={listRef} name="customers">
            <Text>first items only</Text>
          </TourScrollable>
        </TourScope>
        <Probe />
      </TourProvider>
    );
    const view = render(tree(false));
    act(() => api.startTour('t'));
    await advance(500);
    expect(listRef.current.scrollToIndex).not.toHaveBeenCalled();

    view.rerender(tree(true));
    await advance(0);
    expect(listRef.current.scrollToIndex).toHaveBeenCalledWith({
      index: 40,
      animated: true,
      viewPosition: 0.5,
    });
  });
});

describe('Android back button', () => {
  const TWO_STEPS: Record<string, Tour> = {
    t: {
      id: 't',
      steps: [
        { targetId: 'a', title: 'A', description: '' },
        { targetId: 'b', title: 'B', description: '' },
      ],
    },
  };

  it('stays with the tour when a screen adds its own listener before the next step', async () => {
    render(
      <TourProvider tours={TWO_STEPS}>
        <TourTarget name="a">
          <Text>A</Text>
        </TourTarget>
        <TourTarget name="b">
          <Text>B</Text>
        </TourTarget>
        <Probe />
      </TourProvider>,
    );
    act(() => api.startTour('t'));
    await advance(500);
    expect(api.status).toBe('active');

    // e.g. a screen opened by the next step's beforeEnter handles back itself (go back, confirm exit…)
    const screenBack = jest.fn(() => true);
    const screenSubscription = BackHandler.addEventListener('hardwareBackPress', screenBack);
    try {
      act(() => api.nextStep());
      await advance(500);
      expect(api.currentStepIndex).toBe(1);

      act(() => (BackHandler as any).mockPressBack());
      expect(api.activeTour).toBeNull(); // the tour took it
      expect(screenBack).not.toHaveBeenCalled();

      act(() => (BackHandler as any).mockPressBack());
      expect(screenBack).toHaveBeenCalledTimes(1); // and lets go once the tour is over
    } finally {
      screenSubscription.remove();
    }
  });

  it('leaves back to the app while no step is shown (waiting for a target)', async () => {
    render(
      <TourProvider tours={TWO_STEPS}>
        <Probe />
      </TourProvider>,
    );
    const appBack = jest.fn(() => true);
    const subscription = BackHandler.addEventListener('hardwareBackPress', appBack);
    try {
      act(() => api.startTour('t'));
      await advance(500);
      expect(api.status).toBe('waiting');

      act(() => (BackHandler as any).mockPressBack());
      expect(appBack).toHaveBeenCalledTimes(1);
      expect(api.activeTour?.id).toBe('t');
    } finally {
      subscription.remove();
    }
  });
});

describe('visibleInsets', () => {
  it('TourScrollView passes its visibleInsets to the targets inside', () => {
    const controller = createTourController({ tours: ONE_STEP });
    const register = jest.spyOn(controller as any, 'registerTarget');
    render(
      <TourProvider controller={controller}>
        <TourScrollView visibleInsets={{ bottom: 64 }}>
          <TourTarget name="item">
            <Text>Item</Text>
          </TourTarget>
        </TourScrollView>
      </TourProvider>,
    );
    const handle = register.mock.calls.find(([name]) => name === 'item')?.[1] as TargetHandle;
    expect(handle.scrollable?.insets).toEqual({
      top: undefined,
      bottom: 64,
      left: undefined,
      right: undefined,
    });
  });
});
