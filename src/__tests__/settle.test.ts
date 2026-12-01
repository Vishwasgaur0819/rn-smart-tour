import { TourEngine } from '../core/TourEngine';
import type { TargetHandle } from '../core/TourEngine';
import type { TargetMeasurement as Rect, Tour, TourEvent } from '../types';

/**
 * A shown target can be moved by something above it without a layout event on the
 * target itself (e.g. a drawer's safe-area inset applied once it has slid in). The
 * engine re-measures the shown step a few times after it appears.
 */

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

/** A target whose window position is whatever `where.rect` is when measured. */
const movable = (rect: Rect) => {
  const where = { rect };
  const view = {
    measureInWindow: jest.fn((cb: (...a: number[]) => void) =>
      cb(where.rect.x, where.rect.y, where.rect.width, where.rect.height),
    ),
    measureLayout: jest.fn(),
  };
  const handle: TargetHandle = { ref: { current: view }, scope: null, scrollable: null };
  return { where, view, handle };
};

const TOURS: Record<string, Tour> = {
  t: {
    id: 't',
    steps: [
      { targetId: 'mtp', title: 'MTP', description: '' },
      { targetId: 'other', title: 'Other', description: '' },
    ],
  },
};

let engine: TourEngine;
let events: TourEvent[];

beforeEach(() => {
  jest.useFakeTimers();
  events = [];
  engine = new TourEngine({ tours: TOURS, missingTargetTimeoutMs: 3000, onEvent: e => events.push(e) });
});

afterEach(() => {
  engine.dispose();
  jest.useRealTimers();
});

const ROW = { x: 10, y: 656, width: 358, height: 44 };

it('follows a target moved by an ancestor shortly after the step appeared', async () => {
  const mtp = movable(ROW);
  engine.registerTarget('mtp', mtp.handle);
  engine.startTour('t');
  await advance(200);
  expect(engine.getState().presented?.rect).toEqual(ROW);

  // The drawer's safe-area inset lands: everything moves down 24pt, no layout event on the row.
  mtp.where.rect = { ...ROW, y: ROW.y + 24 };
  await advance(1500);

  expect(engine.getState().presented?.rect).toEqual({ ...ROW, y: 680 });
  // Still one step_shown: a re-measure isn't a new step.
  expect(events.filter(e => e.type === 'step_shown')).toHaveLength(1);
});

it('changes nothing (no re-render) when the target stays put', async () => {
  const mtp = movable(ROW);
  engine.registerTarget('mtp', mtp.handle);
  engine.startTour('t');
  await advance(200);
  const shown = engine.getState().presented;

  await advance(2000);
  expect(engine.getState().presented).toBe(shown);
});

it('stops checking once the step has moved on, and checks the new step instead', async () => {
  const mtp = movable(ROW);
  const other = movable({ ...ROW, y: 100 });
  engine.registerTarget('mtp', mtp.handle);
  engine.registerTarget('other', other.handle);
  engine.startTour('t');
  await advance(200);
  engine.nextStep();
  await advance(100);
  const mtpMeasures = mtp.view.measureInWindow.mock.calls.length;

  other.where.rect = { ...ROW, y: 124 };
  await advance(1500);

  expect(mtp.view.measureInWindow.mock.calls.length).toBe(mtpMeasures);
  expect(engine.getState().presented?.rect?.y).toBe(124);
});

it('checks again when the target comes back (e.g. its screen regains focus)', async () => {
  const mtp = movable(ROW);
  const unregister = engine.registerTarget('mtp', mtp.handle);
  engine.startTour('t');
  await advance(200);
  await advance(1500); // first round of checks done

  unregister();
  await advance(100);
  expect(engine.getState().presented).toBeNull();
  engine.registerTarget('mtp', mtp.handle);
  await advance(100);
  expect(engine.getState().presented?.rect).toEqual(ROW);

  mtp.where.rect = { ...ROW, y: 700 };
  await advance(1500);
  expect(engine.getState().presented?.rect?.y).toBe(700);
});

it('stops checking when the tour ends', async () => {
  const mtp = movable(ROW);
  engine.registerTarget('mtp', mtp.handle);
  engine.startTour('t');
  await advance(200);
  engine.stopTour();
  const measures = mtp.view.measureInWindow.mock.calls.length;

  await advance(2000);
  expect(mtp.view.measureInWindow.mock.calls.length).toBe(measures);
});

describe('while a step is shown', () => {
  it('follows a target its scroll container moved long after the step appeared, without scrolling', async () => {
    const mtp = movable(ROW);
    const menu = { scrollTo: jest.fn(), getNativeScrollRef: () => null };
    engine.registerTarget('mtp', {
      ...mtp.handle,
      scrollable: { ref: { current: menu }, horizontal: false },
    });
    engine.startTour('t');
    await advance(3000); // shown, settle checks long done

    // The user drags on the row the step lets them tap: the menu scrolls 18pt.
    mtp.where.rect = { ...ROW, y: ROW.y - 18 };
    await advance(1000);

    expect(engine.getState().presented?.rect).toEqual({ ...ROW, y: ROW.y - 18 });
    expect(menu.scrollTo).not.toHaveBeenCalled(); // never fights the user's scroll
    expect(events.filter(e => e.type === 'step_shown')).toHaveLength(1);
  });

  it('keeps following for as long as the step is shown', async () => {
    const mtp = movable(ROW);
    engine.registerTarget('mtp', mtp.handle);
    engine.startTour('t');
    await advance(500);
    for (const y of [600, 640, 520]) {
      mtp.where.rect = { ...ROW, y };
      await advance(10000);
      expect(engine.getState().presented?.rect?.y).toBe(y);
    }
  });

  it('changes nothing while the target stays put', async () => {
    const mtp = movable(ROW);
    engine.registerTarget('mtp', mtp.handle);
    engine.startTour('t');
    await advance(500);
    const shown = engine.getState().presented;
    await advance(10000);
    expect(engine.getState().presented).toBe(shown);
  });

  it('stops watching when the tour is paused or ends', async () => {
    const mtp = movable(ROW);
    engine.registerTarget('mtp', mtp.handle);
    engine.startTour('t');
    await advance(500);
    engine.pauseTour();
    let measures = mtp.view.measureInWindow.mock.calls.length;
    await advance(3000);
    expect(mtp.view.measureInWindow.mock.calls.length).toBe(measures);

    engine.resumeTour();
    await advance(500);
    engine.stopTour();
    measures = mtp.view.measureInWindow.mock.calls.length;
    await advance(3000);
    expect(mtp.view.measureInWindow.mock.calls.length).toBe(measures);
  });
});
