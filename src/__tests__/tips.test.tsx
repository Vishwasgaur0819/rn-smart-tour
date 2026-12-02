import { Profiler } from 'react';
import { Dimensions, Text, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import {
  TourHotspot,
  TourOverlayHost,
  TourProvider,
  TourSmartTip,
  TourTarget,
  useTour,
  useTourState,
} from '../index';
import type { StorageAdapter, Tour, TourApi, TourEvent } from '../index';
import { hotspotSeenKey, TourEngine, userStorageKey } from '../core/TourEngine';

let api: TourApi;
let tipOpen = false;
const Probe = () => {
  api = useTour();
  tipOpen = useTourState(state => !!state.tip);
  return null;
};

const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

const memoryStorage = () => {
  const data: Record<string, string> = {};
  const adapter: StorageAdapter = {
    getItem: async key => data[key] ?? null,
    setItem: async (key, value) => {
      data[key] = value;
    },
  };
  return { data, adapter };
};

const TOURS: Record<string, Tour> = {
  intro: { id: 'intro', steps: [{ targetId: 'save', title: 'Save', description: '' }] },
};

const dot = (id = 'copy') => screen.queryByTestId(`rn-smart-tour-hotspot-${id}`);

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1080, height: 810, scale: 2, fontScale: 1 });
  jest.spyOn(View.prototype as any, 'measureInWindow').mockImplementation((cb: any) => cb(100, 200, 120, 40));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const app = (props: Partial<React.ComponentProps<typeof TourProvider>> = {}, version?: number) => (
  <TourProvider tours={TOURS} {...(props as any)}>
    <TourHotspot
      id="copy"
      title="Copy a day"
      description="Copy a day's plan to another date."
      version={version}>
      <Text>Copy day</Text>
    </TourHotspot>
    <TourTarget name="save">
      <Text>Save</Text>
    </TourTarget>
    <Text>Remark</Text>
    <TourSmartTip id="remark" title="Remark" description="Why your manager needs this." />
    <Probe />
  </TourProvider>
);

describe('TourHotspot', () => {
  it('shows a dot; tapping it opens the tip; Got it closes it and the dot is gone for good', async () => {
    const { data, adapter } = memoryStorage();
    render(app({ storageAdapter: adapter, userId: 'u1' }));
    await advance(0);
    expect(dot()).toBeTruthy();

    fireEvent.press(dot()!);
    await advance(0);
    expect(screen.getByText("Copy a day's plan to another date.")).toBeTruthy();

    fireEvent.press(screen.getByText('Got it'));
    await advance(0);
    expect(tipOpen).toBe(false);
    expect(dot()).toBeNull();
    expect(JSON.parse(data[userStorageKey('u1')])).toEqual({ [hotspotSeenKey('copy')]: true });
  });

  it('a tap outside the tip closes it and marks the hotspot seen too', async () => {
    render(app());
    await advance(0);
    fireEvent.press(dot()!);
    await advance(0);
    fireEvent.press(screen.getByTestId('rn-smart-tour-tip-outside'));
    await advance(0);
    expect(tipOpen).toBe(false);
    expect(dot()).toBeNull();
  });

  it('a higher version shows the hotspot again', async () => {
    const { adapter } = memoryStorage();
    const view = render(app({ storageAdapter: adapter }, 1));
    await advance(0);
    fireEvent.press(dot()!);
    await advance(0);
    fireEvent.press(screen.getByText('Got it'));
    await advance(0);
    expect(dot()).toBeNull();

    view.rerender(app({ storageAdapter: adapter }, 2));
    await advance(0);
    expect(dot()).toBeTruthy();
  });

  it('is hidden while a tour runs; a tour that starts closes an open tip without marking it seen', async () => {
    render(app());
    await advance(0);
    fireEvent.press(dot()!);
    await advance(0);
    expect(tipOpen).toBe(true);

    act(() => api.startTour('intro'));
    await advance(600);
    expect(tipOpen).toBe(false);
    expect(dot()).toBeNull(); // hidden during the tour

    act(() => api.stopTour(false));
    await advance(0);
    expect(dot()).toBeTruthy(); // not seen: back after the tour
  });

  it('`enabled={false}` hides it', async () => {
    render(
      <TourProvider tours={TOURS}>
        <TourHotspot id="copy" title="T" description="D" enabled={false}>
          <Text>Copy day</Text>
        </TourHotspot>
      </TourProvider>,
    );
    await advance(0);
    expect(dot()).toBeNull();
  });

  it("doesn't open for an element that is off screen", async () => {
    render(app());
    await advance(0);
    (View.prototype as any).measureInWindow.mockImplementation((cb: any) => cb(-400, 200, 120, 40));
    fireEvent.press(dot()!);
    await advance(0);
    expect(tipOpen).toBe(false);
  });
});

describe('TourSmartTip', () => {
  it('opens its tip every time and is never marked seen', async () => {
    render(app());
    await advance(0);
    for (let i = 0; i < 2; i++) {
      fireEvent.press(screen.getByLabelText('Help: Remark'));
      await advance(0);
      expect(screen.getByText('Why your manager needs this.')).toBeTruthy();
      fireEvent.press(screen.getByText('Got it'));
      await advance(0);
      expect(tipOpen).toBe(false);
    }
    expect(api.seenTours).toEqual({});
  });

  it('uses a custom icon when given', async () => {
    render(
      <TourProvider tours={TOURS}>
        <TourSmartTip id="x" title="T" description="D">
          <Text>?</Text>
        </TourSmartTip>
      </TourProvider>,
    );
    expect(screen.getByText('?')).toBeTruthy();
  });
});

describe('with tours and analytics', () => {
  it('a tour that would start by itself waits while a tip is open, and starts once it closes', async () => {
    const engine = new TourEngine({ tours: { intro: { ...TOURS.intro, autoStart: true } } });
    const element = { measureInWindow: (cb: any) => cb(100, 200, 120, 40), measureLayout: jest.fn() };
    const handle = { ref: { current: element }, scope: null, scrollable: null };
    await engine.openTip({ id: 'remark', kind: 'smartTip', title: 'T', description: 'D' }, handle);
    engine.registerTarget('save', handle); // the tour's target is on screen
    await advance(2000);
    expect(engine.getState().tourId).toBeNull();

    engine.closeTip('got_it');
    await advance(1000);
    expect(engine.getState().tourId).toBe('intro');
    engine.dispose();
  });

  it('reports tip_opened and tip_closed with the tip kind', async () => {
    const events: TourEvent[] = [];
    render(app({ onEvent: (e: TourEvent) => events.push(e) }));
    await advance(0);
    fireEvent.press(dot()!);
    await advance(0);
    fireEvent.press(screen.getByText('Got it'));
    await advance(0);
    expect(events.map(e => [e.type, e.tourId, e.tourKind])).toEqual([
      ['tip_opened', 'copy', 'hotspot'],
      ['tip_closed', 'copy', 'hotspot'],
    ]);
    expect(events[1]).toMatchObject({ reason: 'got_it' });
    expect(events[0].runId).toBe(events[1].runId);
  });

  it('draws the tip inside a popup when its element is in one', async () => {
    render(
      <TourProvider tours={TOURS}>
        <TourOverlayHost>
          <TourSmartTip id="in-popup" title="T" description="D" />
        </TourOverlayHost>
      </TourProvider>,
    );
    await advance(0);
    fireEvent.press(screen.getByLabelText('Help: T'));
    await advance(0);
    expect(screen.queryByTestId('rn-smart-tour-host-tip')).toBeTruthy();
    expect(screen.queryByTestId('rn-smart-tour-tip')).toBeNull();
  });

  it("opening and closing tips doesn't re-render the app's own components", async () => {
    let renders = 0;
    const Content = () => {
      renders++;
      return <Text>Copy day</Text>;
    };
    let commits = 0;
    render(
      <TourProvider tours={TOURS}>
        <Profiler id="screen" onRender={() => commits++}>
          <Text>Screen</Text>
          <TourSmartTip id="remark" title="Remark" description="D" />
        </Profiler>
        <TourHotspot id="copy" title="T" description="D">
          <Content />
        </TourHotspot>
      </TourProvider>,
    );
    await advance(0);
    const before = { renders, commits };
    fireEvent.press(dot()!);
    await advance(0);
    fireEvent.press(screen.getByText('Got it'));
    await advance(0);
    fireEvent.press(screen.getByLabelText('Help: Remark'));
    await advance(0);
    fireEvent.press(screen.getByText('Got it'));
    await advance(0);
    expect(renders).toBe(before.renders); // the hotspot's element itself never re-renders
    expect(commits).toBe(before.commits); // nor does the screen around a Smart Tip
  });
});

describe('when the element goes away', () => {
  it('closes its open tip (target_gone), without marking the hotspot seen', async () => {
    const events: TourEvent[] = [];
    const tree = (show: boolean) => (
      <TourProvider tours={TOURS} onEvent={(e: TourEvent) => events.push(e)}>
        {show ? (
          <TourHotspot id="copy" title="T" description="D">
            <Text>Copy day</Text>
          </TourHotspot>
        ) : null}
        <Probe />
      </TourProvider>
    );
    const view = render(tree(true));
    await advance(0);
    fireEvent.press(dot()!);
    await advance(0);
    expect(tipOpen).toBe(true);

    view.rerender(tree(false));
    await advance(0);
    expect(tipOpen).toBe(false);
    expect(events[events.length - 1]).toMatchObject({ type: 'tip_closed', reason: 'target_gone' });
    expect(api.seenTours).toEqual({});
  });
});
