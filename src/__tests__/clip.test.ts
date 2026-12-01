import { Dimensions } from 'react-native';
import { TourEngine } from '../core/TourEngine';
import type { ScrollableHandle, TargetHandle } from '../core/TourEngine';
import type { TargetMeasurement as Rect, Tour, TourEvent } from '../types';

/**
 * The highlight is the part of the target the user can see: clipped to the window and to
 * every scroll container around it. Found on device: on an MTP calendar the first day card
 * was scrolled up under the screen's fixed header and the highlight was drawn over the header.
 */

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const view = (rect: () => Rect) => ({
  measureInWindow: jest.fn((cb: (...a: number[]) => void) => {
    const r = rect();
    cb(r.x, r.y, r.width, r.height);
  }),
  measureLayout: jest.fn(),
});

/** A calendar: a scroll view showing y 128–810 (below a fixed header), a day card at content y 40. */
const calendar = () => {
  let offset = 0;
  const content = {};
  const scrollView = {
    scrollTo: jest.fn(({ y }: { y: number }) => {
      offset = y;
    }),
    getInnerViewRef: () => content,
    getNativeScrollRef: () => view(() => ({ x: 0, y: 128, width: 1080, height: 682 })),
  };
  const card = view(() => ({ x: 13, y: 168 - offset, width: 410, height: 95 }));
  card.measureLayout.mockImplementation((_: any, ok: any) => ok(13, 40, 410, 95));
  const scrollable: ScrollableHandle = { ref: { current: scrollView }, horizontal: false };
  const handle: TargetHandle = { ref: { current: card }, scope: null, scrollable };
  return {
    handle,
    scrollView,
    /** The user scrolls the calendar (content moves up by `y`). */
    scrollBy: (y: number) => {
      offset = y;
    },
  };
};

const TOURS: Record<string, Tour> = {
  w: {
    id: 'w',
    kind: 'walkthrough',
    steps: [{ targetId: 'day', title: 'Plan each day', description: '', interactive: true }],
  },
};

let engine: TourEngine;
let events: TourEvent[];

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1080, height: 810, scale: 2, fontScale: 1 });
  events = [];
  engine = new TourEngine({ tours: TOURS, missingTargetTimeoutMs: 3000, onEvent: e => events.push(e) });
});

afterEach(() => {
  engine.dispose();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('draws only the part of the target its scroll view shows (never over the header)', async () => {
  const cal = calendar();
  engine.registerTarget('day', cal.handle);
  engine.startTour('w');
  await advance(600);
  expect(engine.getState().presented?.rect).toEqual({ x: 13, y: 168, width: 410, height: 95 });

  cal.scrollBy(90); // the card slides up: its top 50pt is under the header
  await advance(1500);
  expect(engine.getState().presented?.rect).toEqual({ x: 13, y: 128, width: 410, height: 45 });
  expect(cal.scrollView.scrollTo).not.toHaveBeenCalled(); // never fights the user's scroll
});

it('hides the step when the target is scrolled out of view, and shows it again when it is back', async () => {
  const cal = calendar();
  engine.registerTarget('day', cal.handle);
  engine.startTour('w');
  await advance(600);

  cal.scrollBy(400); // well past: the card is entirely under the header
  await advance(1000);
  expect(engine.getState().presented).toBeNull();
  expect(engine.getState().paused).toBe(false); // not yet: the user may scroll back

  cal.scrollBy(0);
  await advance(1500);
  expect(engine.getState().presented?.rect).toEqual({ x: 13, y: 168, width: 410, height: 95 });
  expect(cal.scrollView.scrollTo).not.toHaveBeenCalled();
  expect(events.filter(e => e.type === 'step_shown')).toHaveLength(1); // the same step, not a new one
});

it('a walkthrough left scrolled away pauses; Resume scrolls the target back into view', async () => {
  const cal = calendar();
  engine.registerTarget('day', cal.handle);
  engine.startTour('w');
  await advance(600);

  cal.scrollBy(400);
  await advance(4000); // past the missing-target timeout
  expect(engine.getState().paused).toBe(true);

  engine.resumeTour();
  await advance(1500);
  expect(engine.getState()).toMatchObject({ paused: false, stepIndex: 0 });
  expect(cal.scrollView.scrollTo).toHaveBeenCalled();
  expect(engine.getState().presented).not.toBeNull();
});

it('Resume does not pick a target whose scroll container is itself off screen (a closed drawer)', async () => {
  const tours: Record<string, Tour> = {
    w: {
      id: 'w',
      kind: 'walkthrough',
      steps: [
        { targetId: 'menu', title: 'Open the menu', description: '' },
        { targetId: 'drawer.item', title: 'Tap MTP', description: '' },
        { targetId: 'gone', title: 'Open your month', description: '' },
      ],
    },
  };
  engine = new TourEngine({ tours, missingTargetTimeoutMs: 1000 });
  const menuButton: TargetHandle = {
    ref: { current: view(() => ({ x: 13, y: 17, width: 44, height: 44 })) },
    scope: null,
    scrollable: null,
  };
  const drawerMenu = {
    getNativeScrollRef: () => view(() => ({ x: -320, y: 200, width: 320, height: 500 })),
    scrollTo: jest.fn(),
  };
  const drawerItem: TargetHandle = {
    ref: { current: view(() => ({ x: -309, y: 574, width: 297, height: 36 })) },
    scope: null, // a stale scope that says ready
    scrollable: { ref: { current: drawerMenu }, horizontal: false },
  };
  engine.registerTarget('menu', menuButton);
  engine.registerTarget('drawer.item', drawerItem);
  engine.startTour('w');
  await advance(600);
  engine.nextStep();
  engine.nextStep();
  await advance(1500);
  expect(engine.getState().paused).toBe(true);

  engine.resumeTour();
  await advance(600);
  expect(engine.getState().stepIndex).toBe(0);
  expect(drawerMenu.scrollTo).not.toHaveBeenCalled();
});

it('the checks right after a step appears never scroll either', async () => {
  const cal = calendar();
  engine.registerTarget('day', cal.handle);
  engine.startTour('w');
  await advance(100); // shown; settle checks pending
  cal.scrollBy(400); // the user starts scrolling right away
  await advance(1500);
  expect(cal.scrollView.scrollTo).not.toHaveBeenCalled();
  expect(engine.getState().presented).toBeNull();
});

describe('visibleInsets (a bar the app lays over the end of the list)', () => {
  /** A list showing y 0–810 with a 64pt bar over its bottom; a row at content y `rowY`. */
  const listWithBar = (rowY: number) => {
    let offset = 0;
    const content = {};
    const scrollView = {
      scrollTo: jest.fn(({ y }: { y: number }) => {
        offset = y;
      }),
      getInnerViewRef: () => content,
      getNativeScrollRef: () => view(() => ({ x: 0, y: 0, width: 1080, height: 810 })),
    };
    const row = view(() => ({ x: 0, y: rowY - offset, width: 1080, height: 100 }));
    row.measureLayout.mockImplementation((_: any, ok: any) => ok(0, rowY, 1080, 100));
    const handle: TargetHandle = {
      ref: { current: row },
      scope: null,
      scrollable: { ref: { current: scrollView }, horizontal: false, insets: { bottom: 64 } },
    };
    return { handle, scrollView };
  };

  it('stops the highlight at the bar', async () => {
    const list = listWithBar(700); // 700–800: its lower part is under the bar (746–810)
    engine.registerTarget('day', list.handle);
    engine.startTour('w');
    await advance(1000);
    // It was scrolled so it sits in the uncovered part, centred there: (746 - 100) / 2.
    expect(list.scrollView.scrollTo).toHaveBeenCalledWith({ y: 700 - 323, animated: true });
    expect(engine.getState().presented?.rect).toEqual({ x: 0, y: 323, width: 1080, height: 100 });
  });

  it('never counts the part under the bar as visible', async () => {
    const list = listWithBar(300);
    engine.registerTarget('day', list.handle);
    engine.startTour('w');
    await advance(600);
    expect(engine.getState().presented?.rect).toEqual({ x: 0, y: 300, width: 1080, height: 100 });
  });
});
