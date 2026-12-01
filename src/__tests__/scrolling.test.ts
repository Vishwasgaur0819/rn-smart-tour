import { TourEngine } from '../core/TourEngine';
import type { ScopeHandle, ScrollableHandle, TargetHandle } from '../core/TourEngine';
import { scrollToIndexFailedHandler } from '../react/TourScrollable';
import type { TargetMeasurement as Rect, Tour, TourStep } from '../types';

const fakeView = (rect: () => Rect) => ({
  measureInWindow: jest.fn((cb: (...a: number[]) => void) => {
    const r = rect();
    cb(r.x, r.y, r.width, r.height);
  }),
  measureLayout: jest.fn(),
});

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

const tourOf = (step: Partial<TourStep> = {}): Record<string, Tour> => ({
  t: { id: 't', steps: [{ targetId: 'item', title: 'Item', description: '', ...step }] },
});

let engine: TourEngine;
const setup = (tours: Record<string, Tour>) => {
  engine = new TourEngine({ tours, missingTargetTimeoutMs: 3000 });
  return engine;
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  engine?.dispose();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('nested scroll containers', () => {
  /**
   * A vertical page (window y 100–600) with a horizontal row 1500 down its content; the
   * target is 1000 along the row (row viewport 400 wide). Both scroll for real.
   */
  const nestedSetup = ({ rowY = 1500, itemX = 1000 } = {}) => {
    let pageOffset = 0;
    let rowOffset = 0;
    const pageContent = {};
    const rowContent = {};
    const page = {
      scrollTo: jest.fn(({ y }: { y: number }) => {
        pageOffset = y;
      }),
      getInnerViewRef: () => pageContent,
      getNativeScrollRef: () => fakeView(() => ({ x: 0, y: 100, width: 400, height: 500 })),
    };
    const row = {
      scrollTo: jest.fn(({ x }: { x: number }) => {
        rowOffset = x;
      }),
      getInnerViewRef: () => rowContent,
      getNativeScrollRef: () =>
        fakeView(() => ({ x: 0, y: 100 + rowY - pageOffset, width: 400, height: 50 })),
    };
    const target = fakeView(() => ({
      x: itemX - rowOffset,
      y: 100 + rowY - pageOffset,
      width: 100,
      height: 50,
    }));
    target.measureLayout.mockImplementation((relativeTo: any, ok: any) =>
      relativeTo === rowContent ? ok(itemX, 0, 100, 50) : ok(itemX - rowOffset, rowY, 100, 50),
    );
    const pageHandle: ScrollableHandle = { ref: { current: page }, horizontal: false, parent: null };
    const rowHandle: ScrollableHandle = { ref: { current: row }, horizontal: true, parent: pageHandle };
    const handle: TargetHandle = { ref: { current: target }, scope: null, scrollable: rowHandle };
    return { page, row, handle };
  };

  it('scrolls the row sideways, then the page down, and shows the target where it lands', async () => {
    setup(tourOf());
    const { page, row, handle } = nestedSetup();
    engine.registerTarget('item', handle);
    engine.startTour('t');
    await advance(1000);

    // Centred in each: row 1000 - (400 - 100) / 2, page 1500 - (500 - 50) / 2.
    expect(row.scrollTo).toHaveBeenCalledWith({ x: 850, animated: true });
    expect(page.scrollTo).toHaveBeenCalledWith({ y: 1275, animated: true });
    expect(row.scrollTo.mock.invocationCallOrder[0]).toBeLessThan(page.scrollTo.mock.invocationCallOrder[0]);
    expect(engine.getState().presented?.rect).toEqual({ x: 150, y: 325, width: 100, height: 50 });
  });

  it('waits for the inner scroll to settle before deciding about the outer one', async () => {
    setup(tourOf());
    const { page, row, handle } = nestedSetup();
    engine.registerTarget('item', handle);
    engine.startTour('t');
    await advance(100);
    expect(row.scrollTo).toHaveBeenCalled();
    expect(page.scrollTo).not.toHaveBeenCalled();
    await advance(300);
    expect(page.scrollTo).toHaveBeenCalled();
  });

  it('only scrolls the containers that need it', async () => {
    setup(tourOf());
    const { page, row, handle } = nestedSetup({ rowY: 200, itemX: 1000 }); // row already on screen
    engine.registerTarget('item', handle);
    engine.startTour('t');
    await advance(1000);

    expect(row.scrollTo).toHaveBeenCalled();
    expect(page.scrollTo).not.toHaveBeenCalled();
    expect(engine.getState().presented?.rect).toEqual({ x: 150, y: 300, width: 100, height: 50 });
  });
});

describe('scrollToIndex steps', () => {
  const STEP = { scrollToIndex: { list: 'customers', index: 40 } };

  const list = (scope: ScopeHandle | null = null) => {
    const ref = { scrollToIndex: jest.fn() };
    const handle: ScrollableHandle = { ref: { current: ref }, horizontal: false, parent: null, scope };
    return { ref, handle };
  };
  const item = (): TargetHandle => ({
    ref: { current: fakeView(() => ({ x: 0, y: 300, width: 400, height: 50 })) },
    scope: null,
    scrollable: null,
  });

  it('scrolls the named list to the item when it isn’t rendered, then shows it once it is', async () => {
    setup(tourOf(STEP));
    const { ref, handle } = list();
    engine.registerList('customers', handle);
    engine.startTour('t');
    await advance(0);

    expect(ref.scrollToIndex).toHaveBeenCalledWith({ index: 40, animated: true, viewPosition: 0.5 });
    expect(engine.getState().presented).toBeNull();

    engine.registerTarget('item', item()); // the list rendered the item
    await advance(500);
    expect(engine.getState().presented?.rect?.y).toBe(300);
  });

  it('does nothing when the item is already rendered', async () => {
    setup(tourOf(STEP));
    const { ref, handle } = list();
    engine.registerList('customers', handle);
    engine.registerTarget('item', item());
    engine.startTour('t');
    await advance(500);

    expect(ref.scrollToIndex).not.toHaveBeenCalled();
    expect(engine.getState().presented).not.toBeNull();
  });

  it('scrolls once per step, not on every re-check', async () => {
    setup(tourOf(STEP));
    const { ref, handle } = list();
    engine.registerList('customers', handle);
    engine.startTour('t');
    await advance(0);
    engine.notifyScopeChanged();
    engine.notifyScopeChanged();
    await advance(500);

    expect(ref.scrollToIndex).toHaveBeenCalledTimes(1);
  });

  it('scrolls a list that registers after the step started (e.g. its screen opened in beforeEnter)', async () => {
    setup(tourOf(STEP));
    engine.startTour('t');
    await advance(200);
    const { ref, handle } = list();
    engine.registerList('customers', handle);

    expect(ref.scrollToIndex).toHaveBeenCalledTimes(1);
  });

  it('waits for the list’s screen to be ready', async () => {
    setup(tourOf(STEP));
    const scope: ScopeHandle = { ready: false, parent: null };
    const { ref, handle } = list(scope);
    engine.registerList('customers', handle);
    engine.startTour('t');
    await advance(500);
    expect(ref.scrollToIndex).not.toHaveBeenCalled();

    scope.ready = true;
    engine.notifyScopeChanged();
    expect(ref.scrollToIndex).toHaveBeenCalledTimes(1);
  });

  it('waits for beforeEnter', async () => {
    let finishNavigation = () => {};
    const navigation = new Promise<void>(resolve => (finishNavigation = resolve));
    setup(tourOf({ ...STEP, beforeEnter: () => navigation }));
    const { ref, handle } = list();
    engine.registerList('customers', handle);
    engine.startTour('t');
    await advance(500);
    expect(ref.scrollToIndex).not.toHaveBeenCalled();

    finishNavigation();
    await advance(0);
    expect(ref.scrollToIndex).toHaveBeenCalledTimes(1);
  });

  it('scrolls again for the next step that needs it', async () => {
    const tours: Record<string, Tour> = {
      t: {
        id: 't',
        steps: [
          { targetId: 'first', title: '1', description: '', scrollToIndex: { list: 'customers', index: 10 } },
          {
            targetId: 'second',
            title: '2',
            description: '',
            scrollToIndex: { list: 'customers', index: 80 },
          },
        ],
      },
    };
    setup(tours);
    const { ref, handle } = list();
    engine.registerList('customers', handle);
    engine.startTour('t');
    await advance(0);
    engine.registerTarget('first', item());
    await advance(500);
    engine.nextStep();
    await advance(0);

    expect(ref.scrollToIndex.mock.calls.map(([arg]) => arg.index)).toEqual([10, 80]);
  });

  it('warns (in development) when the list can’t scroll to an index, and the step still times out as usual', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    setup(tourOf(STEP));
    const ref = {
      scrollToIndex: jest.fn(() => {
        throw new Error(
          'scrollToIndex should be used in conjunction with getItemLayout or onScrollToIndexFailed',
        );
      }),
    };
    engine.registerList('customers', { ref: { current: ref }, horizontal: false, parent: null });
    engine.startTour('t');
    await advance(0);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('onScrollToIndexFailed'), expect.any(Error));
    expect(engine.getState().tourId).toBe('t');
    await advance(3000);
    expect(engine.getState().tourId).toBeNull(); // the usual missing-target ending
  });

  it('warns (in development) when the named container is a plain ScrollView', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    setup(tourOf(STEP));
    engine.registerList('customers', { ref: { current: { scrollTo: jest.fn() } }, horizontal: false });
    engine.startTour('t');
    await advance(0);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('has no scrollToIndex'));
  });

  it('uses the newest list registered under the name once the old one unregisters', async () => {
    setup(tourOf(STEP));
    const old = list();
    const unregister = engine.registerList('customers', old.handle);
    const current = list();
    engine.registerList('customers', current.handle);
    unregister();
    engine.startTour('t');
    await advance(0);

    expect(old.ref.scrollToIndex).not.toHaveBeenCalled();
    expect(current.ref.scrollToIndex).toHaveBeenCalledTimes(1);
  });
});

describe('scrollToIndexFailedHandler', () => {
  const failed = (index: number) => ({ index, highestMeasuredFrameIndex: 9, averageItemLength: 60 });

  it('jumps near the item from the average item size, then tries scrollToIndex again', () => {
    const listRef = { current: { scrollToOffset: jest.fn(), scrollToIndex: jest.fn() } };
    const handler = scrollToIndexFailedHandler(listRef);

    handler(failed(40));
    expect(listRef.current.scrollToOffset).toHaveBeenCalledWith({ offset: 2400, animated: false });
    expect(listRef.current.scrollToIndex).not.toHaveBeenCalled();
    jest.advanceTimersByTime(50);
    expect(listRef.current.scrollToIndex).toHaveBeenCalledWith({
      index: 40,
      animated: true,
      viewPosition: 0.5,
    });
  });

  it('gives up on an item after 5 tries, and starts counting again for another item', () => {
    const listRef = { current: { scrollToOffset: jest.fn(), scrollToIndex: jest.fn() } };
    const handler = scrollToIndexFailedHandler(listRef);

    for (let i = 0; i < 8; i++) handler(failed(40));
    expect(listRef.current.scrollToOffset).toHaveBeenCalledTimes(5);

    handler(failed(12));
    expect(listRef.current.scrollToOffset).toHaveBeenCalledTimes(6);
  });

  it('does nothing once the list has unmounted', () => {
    const listRef = { current: null as any };
    const handler = scrollToIndexFailedHandler(listRef);
    expect(() => {
      handler(failed(40));
      jest.advanceTimersByTime(50);
    }).not.toThrow();
  });
});
