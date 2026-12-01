import { Text, View } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { TourProvider, TourTarget, useTour } from '../index';
import type { TourApi } from '../index';
import { DrawerTourScope, useStartTourAfterDrawerClose } from '../react-navigation';
import type { DrawerNavigationLike } from '../react-navigation';

// The drawer helpers don't use it; the entry imports it for NavigationTourScope.
jest.mock('@react-navigation/native', () => ({ useIsFocused: jest.fn(), useNavigation: jest.fn() }));

type Listener = (event: { data?: { closing?: boolean } }) => void;

/** A stand-in for the drawer navigator's `navigation`: emits transitions, holds a drawer state. */
interface FakeDrawer {
  status: 'open' | 'closed';
  navigation: DrawerNavigationLike;
  listenerCount: (event: string) => number;
  emit: (event: 'transitionStart' | 'transitionEnd', closing: boolean) => void;
  slide: (to: 'open' | 'closed', ms?: number) => Promise<void>;
}

const createDrawer = (status: 'open' | 'closed' = 'closed'): FakeDrawer => {
  const listeners: Record<string, Listener[]> = {};
  const drawer: FakeDrawer = {
    status,
    navigation: {
      addListener: (event: string, callback: Listener) => {
        (listeners[event] ??= []).push(callback);
        return () => {
          listeners[event] = listeners[event].filter(cb => cb !== callback);
        };
      },
      getState: () => ({
        type: 'drawer',
        default: 'closed',
        history: [{ type: 'drawer', status: drawer.status }],
      }),
    } as DrawerNavigationLike,
    listenerCount: (event: string) => listeners[event]?.length ?? 0,
    emit: (event: 'transitionStart' | 'transitionEnd', closing: boolean) =>
      act(() => (listeners[event] ?? []).forEach(listener => listener({ data: { closing } }))),
    /** Opening (or closing) slide: state changes first, then the animation reports its start and end. */
    slide: async (to: 'open' | 'closed', ms = 250) => {
      drawer.status = to;
      drawer.emit('transitionStart', to === 'closed');
      await advance(ms);
      drawer.emit('transitionEnd', to === 'closed');
    },
  };
  return drawer;
};

let api: TourApi;
const Probe = () => {
  api = useTour();
  return null;
};

const TOURS = {
  menu: { id: 'menu', steps: [{ targetId: 'menu.help', title: 'Help', description: '' }] },
  screen: { id: 'screen', steps: [{ targetId: 'screen.save', title: 'Save', description: '' }] },
};

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

const shownTarget = () => {
  const presented =
    api.status === 'active' ? api.activeTour?.steps[api.currentStepIndex].targetId : undefined;
  return presented ?? null;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(View.prototype as any, 'measureInWindow').mockImplementation((cb: any) => cb(10, 20, 100, 40));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('DrawerTourScope', () => {
  const renderDrawer = (drawer: ReturnType<typeof createDrawer>, permanent?: boolean) =>
    render(
      <TourProvider tours={TOURS} missingTargetTimeoutMs={5000}>
        <DrawerTourScope navigation={drawer.navigation} permanent={permanent}>
          <TourTarget name="menu.help">
            <Text>Help</Text>
          </TourTarget>
        </DrawerTourScope>
        <Probe />
      </TourProvider>,
    );

  it('waits for the drawer to finish sliding open, and hides the step as it starts to close', async () => {
    const drawer = createDrawer('closed');
    renderDrawer(drawer);
    act(() => api.startTour('menu'));
    await advance(500);
    expect(api.status).toBe('waiting'); // drawer content is mounted, but closed

    drawer.status = 'open';
    drawer.emit('transitionStart', false);
    await advance(200);
    expect(api.status).toBe('waiting'); // still sliding in

    drawer.emit('transitionEnd', false);
    await advance(200);
    expect(shownTarget()).toBe('menu.help');

    drawer.status = 'closed';
    drawer.emit('transitionStart', true);
    await advance(100);
    expect(api.status).toBe('waiting');
  });

  it('is active straight away when the drawer is already open', async () => {
    renderDrawer(createDrawer('open'));
    act(() => api.startTour('menu'));
    await advance(500);
    expect(shownTarget()).toBe('menu.help');
  });

  it('is always active for a permanent drawer, which never slides', async () => {
    renderDrawer(createDrawer('closed'), true);
    act(() => api.startTour('menu'));
    await advance(500);
    expect(shownTarget()).toBe('menu.help');
  });

  it('falls back to the drawer state if an opening slide never reports its end', async () => {
    const drawer = createDrawer('closed');
    renderDrawer(drawer);
    act(() => api.startTour('menu'));
    drawer.status = 'open';
    drawer.emit('transitionStart', false);
    await advance(900);
    expect(api.status).toBe('waiting');

    await advance(100); // the 1000 ms fallback (React renders the scope change after this act)
    await advance(500); // the step is measured
    expect(shownTarget()).toBe('menu.help');
  });

  it('a closing slide that ends leaves it inactive', async () => {
    const drawer = createDrawer('open');
    renderDrawer(drawer);
    await drawer.slide('closed');
    act(() => api.startTour('menu'));
    await advance(500);
    expect(api.status).toBe('waiting');
  });
});

describe('useStartTourAfterDrawerClose', () => {
  let startAfterClose: ReturnType<typeof useStartTourAfterDrawerClose>;
  const Menu = ({ drawer, fallbackMs }: { drawer: ReturnType<typeof createDrawer>; fallbackMs?: number }) => {
    startAfterClose = useStartTourAfterDrawerClose(drawer.navigation, { fallbackMs });
    return null;
  };
  const renderMenu = (drawer: ReturnType<typeof createDrawer>, fallbackMs?: number) =>
    render(
      <TourProvider tours={TOURS}>
        <TourTarget name="screen.save">
          <Text>Save</Text>
        </TourTarget>
        <Menu drawer={drawer} fallbackMs={fallbackMs} />
        <Probe />
      </TourProvider>,
    );

  it('starts the tour when the drawer has finished closing, not before', async () => {
    const drawer = createDrawer('open');
    renderMenu(drawer, 5000);
    act(() => startAfterClose('screen'));

    drawer.status = 'closed';
    drawer.emit('transitionStart', true);
    await advance(200);
    expect(api.activeTour).toBeNull(); // still sliding away

    drawer.emit('transitionEnd', true);
    await advance(500);
    expect(shownTarget()).toBe('screen.save');
    expect(drawer.listenerCount('transitionEnd')).toBe(0); // unsubscribed
  });

  it('ignores the end of an opening slide', async () => {
    const drawer = createDrawer('closed');
    renderMenu(drawer, 5000);
    act(() => startAfterClose('screen'));
    drawer.emit('transitionEnd', false);
    await advance(500);
    expect(api.activeTour).toBeNull();
  });

  it('starts after the fallback when the drawer reports no close', async () => {
    renderMenu(createDrawer('closed'));
    act(() => startAfterClose('screen'));
    await advance(599);
    expect(api.activeTour).toBeNull();
    await advance(1);
    expect(api.activeTour?.id).toBe('screen');
  });

  it('passes the options on (force a seen tour)', async () => {
    const drawer = createDrawer('open');
    renderMenu(drawer, 5000);
    act(() => api.startTour('screen'));
    await advance(500);
    act(() => api.nextStep()); // seen
    expect(api.seenTours.screen).toBe(true);

    act(() => startAfterClose('screen', { force: true }));
    drawer.emit('transitionEnd', true);
    await advance(500);
    expect(api.activeTour?.id).toBe('screen');
  });

  it('a second call replaces the pending one', async () => {
    const drawer = createDrawer('open');
    renderMenu(drawer, 5000);
    act(() => startAfterClose('menu'));
    act(() => startAfterClose('screen'));
    expect(drawer.listenerCount('transitionEnd')).toBe(1);

    drawer.emit('transitionEnd', true);
    await advance(0);
    expect(api.activeTour?.id).toBe('screen');
  });

  it('is cancelled on unmount', async () => {
    const drawer = createDrawer('open');
    const view = renderMenu(drawer);
    act(() => startAfterClose('screen'));
    view.unmount();
    expect(drawer.listenerCount('transitionEnd')).toBe(0);
    await advance(1000); // the fallback timer is gone too: nothing throws
  });
});
