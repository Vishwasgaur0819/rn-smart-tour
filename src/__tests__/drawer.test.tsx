import { Dimensions, Text, View } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { TourProvider, TourTarget, useTour } from '../index';
import type { TourApi } from '../index';
import { DrawerTourScope, useStartTourAfterDrawerClose } from '../react-navigation';
import type { DrawerNavigationLike } from '../react-navigation';

// The drawer helpers don't use it; the entry imports it for NavigationTourScope.
jest.mock('@react-navigation/native', () => ({ useIsFocused: jest.fn(), useNavigation: jest.fn() }));

/**
 * A stand-in for the drawer navigator's `navigation` (the `drawerContent` prop): only its
 * state, as in React Navigation 7, whose drawer transition events reach no listener.
 */
interface FakeDrawer {
  status: 'open' | 'closed';
  navigation: DrawerNavigationLike;
}
const createDrawer = (status: 'open' | 'closed' = 'closed'): FakeDrawer => {
  const drawer: FakeDrawer = {
    status,
    navigation: {
      getState: () => ({
        type: 'drawer',
        default: 'closed',
        history: [
          { type: 'route', key: 'Dashboard' },
          ...(drawer.status === 'open' ? [{ type: 'drawer', status: 'open' }] : []),
        ],
      }),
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

/** Where the drawer item is in the window: off screen to the left while the drawer is closed. */
let itemX = -300;

beforeEach(() => {
  jest.useFakeTimers();
  itemX = -300;
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1080, height: 810, scale: 2, fontScale: 1 });
  jest
    .spyOn(View.prototype as any, 'measureInWindow')
    .mockImplementation((cb: any) => cb(itemX, 574, 297, 36));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('DrawerTourScope', () => {
  const tree = (drawer: FakeDrawer, props: { permanent?: boolean; open?: boolean } = {}) => (
    <TourProvider tours={TOURS} missingTargetTimeoutMs={8000}>
      <DrawerTourScope navigation={drawer.navigation} {...props}>
        <TourTarget name="menu.help">
          <Text>Help</Text>
        </TourTarget>
      </DrawerTourScope>
      <Probe />
    </TourProvider>
  );

  it('is inactive while the drawer state says closed, active once it says open', async () => {
    const drawer = createDrawer('closed');
    const view = render(tree(drawer));
    act(() => api.startTour('menu'));
    await advance(1000);
    expect(api.status).toBe('waiting');

    // The drawer opens: the navigator re-renders the drawer content with the new state.
    drawer.status = 'open';
    itemX = 11;
    view.rerender(tree(drawer));
    await advance(600);
    expect(api.status).toBe('active');
  });

  it('becomes inactive as soon as the drawer is told to close (the step waits again)', async () => {
    const drawer = createDrawer('open');
    itemX = 11;
    const view = render(tree(drawer));
    act(() => api.startTour('menu'));
    await advance(600);
    expect(api.status).toBe('active');

    drawer.status = 'closed';
    view.rerender(tree(drawer));
    await advance(100);
    expect(api.status).toBe('waiting');
  });

  it('`open` overrides the navigation state (e.g. useDrawerStatus)', async () => {
    itemX = 11;
    render(tree(createDrawer('closed'), { open: true }));
    act(() => api.startTour('menu'));
    await advance(600);
    expect(api.status).toBe('active');
  });

  it('is always active for a permanent drawer', async () => {
    itemX = 11;
    render(tree(createDrawer('closed'), { permanent: true }));
    act(() => api.startTour('menu'));
    await advance(600);
    expect(api.status).toBe('active');
  });

  it('waits while the item is still off screen (drawer sliding in), then shows it', async () => {
    render(tree(createDrawer('open'))); // told to open; still sliding in
    act(() => api.startTour('menu'));
    await advance(1000);
    expect(api.status).toBe('waiting'); // measured at x = -300: not on screen

    itemX = 11; // slid in
    await advance(1000);
    expect(api.status).toBe('active');
  });
});

describe('useStartTourAfterDrawerClose', () => {
  let startAfterClose: ReturnType<typeof useStartTourAfterDrawerClose>;
  const Menu = ({ drawer }: { drawer: FakeDrawer }) => {
    startAfterClose = useStartTourAfterDrawerClose(drawer.navigation);
    return null;
  };
  const renderMenu = (drawer: FakeDrawer) => {
    itemX = 11; // the screen's target is on screen
    return render(
      <TourProvider tours={TOURS}>
        <TourTarget name="screen.save">
          <Text>Save</Text>
        </TourTarget>
        <Menu drawer={drawer} />
        <Probe />
      </TourProvider>,
    );
  };

  it('starts once the drawer state says closed and its slide has had time to finish', async () => {
    const drawer = createDrawer('open');
    renderMenu(drawer);
    act(() => startAfterClose('screen'));
    await advance(1000);
    expect(api.activeTour).toBeNull(); // still open

    drawer.status = 'closed'; // the app closed it
    await advance(400);
    expect(api.activeTour).toBeNull(); // sliding away
    await advance(200);
    expect(api.activeTour?.id).toBe('screen');
  });

  it('a drawer that is already closed starts after the slide time', async () => {
    renderMenu(createDrawer('closed'));
    act(() => startAfterClose('screen'));
    await advance(440);
    expect(api.activeTour).toBeNull();
    await advance(60);
    expect(api.activeTour?.id).toBe('screen');
  });

  it('starts anyway if the state never says closed (2 s)', async () => {
    renderMenu(createDrawer('open'));
    act(() => startAfterClose('screen'));
    await advance(1900);
    expect(api.activeTour).toBeNull();
    await advance(200);
    expect(api.activeTour?.id).toBe('screen');
  });

  it('passes the options on (force a seen tour)', async () => {
    renderMenu(createDrawer('closed'));
    act(() => api.startTour('screen'));
    await advance(500);
    act(() => api.nextStep()); // seen
    expect(api.seenTours.screen).toBe(true);

    act(() => startAfterClose('screen', { force: true }));
    await advance(600);
    expect(api.activeTour?.id).toBe('screen');
  });

  it('a second call replaces the pending one', async () => {
    renderMenu(createDrawer('closed'));
    act(() => startAfterClose('menu'));
    act(() => startAfterClose('screen'));
    await advance(600);
    expect(api.activeTour?.id).toBe('screen');
  });

  it('is cancelled on unmount', async () => {
    const view = renderMenu(createDrawer('closed'));
    act(() => startAfterClose('screen'));
    view.unmount();
    await advance(3000); // nothing starts or throws after unmount
  });
});
