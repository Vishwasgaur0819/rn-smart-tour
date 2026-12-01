import { Dimensions, Text, View } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { TourEngine } from '../core/TourEngine';
import type { ScopeHandle, TargetHandle } from '../core/TourEngine';
import { TourProvider, TourScope, TourTarget, useTour } from '../index';
import type { TargetMeasurement as Rect, Tour, TourApi } from '../types';

/**
 * A target counts only when it is on screen: registered in an active scope *and*
 * inside the window (like the "element is visible" rule of digital adoption tools).
 * Found on device: a drawer item, kept mounted off screen while the drawer was closed,
 * was picked by Resume and drawn at x = -309.
 */

const WINDOW = { width: 1080, height: 810, scale: 2, fontScale: 1 };
const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

const at = (rect: Rect) => {
  const where = { rect };
  const view = {
    measureInWindow: jest.fn((cb: (...a: number[]) => void) =>
      cb(where.rect.x, where.rect.y, where.rect.width, where.rect.height),
    ),
    measureLayout: jest.fn(),
  };
  const handle = (scope: ScopeHandle | null = null): TargetHandle => ({
    ref: { current: view },
    scope,
    scrollable: null,
  });
  return { where, view, handle };
};

const ON = { x: 11, y: 138, width: 300, height: 40 };
const OFF_LEFT = { x: -309, y: 574, width: 297, height: 36 }; // a closed drawer's row

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Dimensions, 'get').mockReturnValue(WINDOW);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('engine', () => {
  let engine: TourEngine;
  afterEach(() => engine.dispose());

  const oneStep: Record<string, Tour> = {
    t: { id: 't', steps: [{ targetId: 'a', title: 'A', description: '' }] },
  };

  it('waits while the target is entirely off screen, shows it once it is on screen', async () => {
    engine = new TourEngine({ tours: oneStep, missingTargetTimeoutMs: 5000 });
    const a = at(OFF_LEFT);
    engine.registerTarget('a', a.handle());
    engine.startTour('t');
    await advance(1000);
    expect(engine.getState().presented).toBeNull();

    a.where.rect = ON;
    await advance(600);
    expect(engine.getState().presented?.rect).toEqual(ON);
  });

  it('a partly visible target counts (e.g. a section taller than the screen)', async () => {
    engine = new TourEngine({ tours: oneStep });
    const tall = { x: 13, y: 93, width: 343, height: 1200 };
    engine.registerTarget('a', at(tall).handle());
    engine.startTour('t');
    await advance(600);
    // Drawn as its visible part: cut at the bottom of the window (810).
    expect(engine.getState().presented?.rect).toEqual({ ...tall, height: 810 - 93 });
  });

  it('hides a shown step whose target goes off screen, and shows it again when it is back', async () => {
    engine = new TourEngine({ tours: oneStep, missingTargetTimeoutMs: 5000 });
    const a = at(ON);
    engine.registerTarget('a', a.handle());
    engine.startTour('t');
    await advance(600);
    expect(engine.getState().presented).not.toBeNull();

    a.where.rect = OFF_LEFT; // e.g. its drawer closed
    await advance(1200);
    expect(engine.getState().presented).toBeNull();

    a.where.rect = ON;
    await advance(1200);
    expect(engine.getState().presented?.rect).toEqual(ON);
  });

  it('Resume skips a step whose target is registered but off screen', async () => {
    // Like "Submit my MTP": menu button (on screen), drawer item (closed drawer), list (gone).
    const tours: Record<string, Tour> = {
      w: {
        id: 'w',
        kind: 'walkthrough',
        steps: [
          { targetId: 'menu', title: 'Open the menu', description: '' },
          { targetId: 'drawer.mtp', title: 'Tap MTP', description: '' },
          { targetId: 'mtp.list', title: 'Open your month', description: '' },
        ],
      },
    };
    engine = new TourEngine({ tours, missingTargetTimeoutMs: 1000 });
    engine.registerTarget('menu', at(ON).handle());
    engine.registerTarget('drawer.mtp', at(OFF_LEFT).handle()); // its (stale) scope says ready
    engine.startTour('w');
    await advance(600);
    engine.nextStep();
    engine.nextStep(); // on "Open your month", whose target isn't there
    await advance(1500);
    expect(engine.getState().paused).toBe(true);

    engine.resumeTour();
    await advance(600);
    expect(engine.getState()).toMatchObject({ paused: false, stepIndex: 0 });
    expect(engine.getState().presented?.rect).toEqual(ON);
  });

  describe('canGoBack', () => {
    const tours: Record<string, Tour> = {
      t: {
        id: 't',
        steps: [
          { title: 'Intro', description: '' },
          { targetId: 'a', title: 'A', description: '' },
          { targetId: 'b', title: 'B', description: '' },
        ],
      },
    };

    it('is false on the first step, true back to a centred step', async () => {
      engine = new TourEngine({ tours });
      engine.registerTarget('a', at(ON).handle());
      engine.startTour('t');
      await advance(100);
      expect(engine.canGoBack()).toBe(false);
      engine.nextStep();
      await advance(600);
      expect(engine.canGoBack()).toBe(true);
    });

    it("follows whether the previous step's target is available now", async () => {
      engine = new TourEngine({ tours });
      const scope: ScopeHandle = { ready: true, parent: null };
      engine.registerTarget('a', at(ON).handle(scope));
      engine.registerTarget('b', at(ON).handle());
      engine.startTour('t');
      engine.nextStep();
      await advance(600);
      engine.nextStep();
      await advance(600);
      expect(engine.canGoBack()).toBe(true);

      scope.ready = false; // e.g. the previous screen is no longer focused
      engine.notifyScopeChanged();
      expect(engine.canGoBack()).toBe(false);
    });
  });
});

describe('built-in card', () => {
  let api: TourApi;
  const Probe = () => {
    api = useTour();
    return null;
  };

  it("shows Back only when the previous step's element is available", async () => {
    jest
      .spyOn(View.prototype as any, 'measureInWindow')
      .mockImplementation((cb: any) => cb(11, 138, 300, 40));
    const tours: Record<string, Tour> = {
      t: {
        id: 't',
        steps: [
          { targetId: 'list', title: 'Open your month', description: '' },
          { targetId: 'day', title: 'Plan each day', description: '' },
        ],
      },
    };
    const tree = (listScreenFocused: boolean) => (
      <TourProvider tours={tours}>
        <TourScope active={listScreenFocused}>
          <TourTarget name="list">
            <Text>List</Text>
          </TourTarget>
        </TourScope>
        <TourTarget name="day">
          <Text>Day</Text>
        </TourTarget>
        <Probe />
      </TourProvider>
    );
    const view = render(tree(true));
    act(() => api.startTour('t'));
    await act(() => advance(600));
    act(() => api.nextStep());
    await act(() => advance(600));
    expect(screen.queryByText('Back')).toBeTruthy();

    // The list screen is behind the calendar now: Back would leave the user waiting.
    view.rerender(tree(false));
    act(() => api.prevStep());
    act(() => api.nextStep()); // re-present the step so the card re-renders
    await act(() => advance(600));
    expect(api.currentStepIndex).toBe(1);
    expect(screen.queryByText('Back')).toBeNull();
  });
});
