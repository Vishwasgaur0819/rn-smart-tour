import { autoStartStateKey, TourEngine } from '../core/TourEngine';
import type { TargetHandle } from '../core/TourEngine';
import type { StorageAdapter, Tour } from '../types';

/**
 * House rules for tours that start by themselves: at most N per app session, a quiet gap
 * after one ends (kept across restarts), and the highest priority first. Tours the user
 * starts (`startTour`) are never held back.
 */

const MIN = 60_000;
const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

const target = (): TargetHandle => ({
  ref: {
    current: {
      measureInWindow: jest.fn((cb: (...a: number[]) => void) => cb(10, 20, 100, 40)),
      measureLayout: jest.fn(),
    },
  },
  scope: null,
  scrollable: null,
});

const tour = (id: string, extra: Partial<Tour> = {}): Tour => ({
  id,
  autoStart: true,
  steps: [{ targetId: id, title: id, description: '' }],
  ...extra,
});

const memoryStorage = (initial: Record<string, string> = {}) => {
  const data: Record<string, string> = { ...initial };
  const adapter: StorageAdapter = {
    getItem: jest.fn(async (key: string) => data[key] ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      data[key] = value;
    }),
  };
  return { data, adapter };
};

let engines: TourEngine[] = [];
const create = (options: ConstructorParameters<typeof TourEngine>[0]) => {
  const engine = new TourEngine({ missingTargetTimeoutMs: 1000, ...options });
  for (const id of Object.keys(options.tours)) engine.registerTarget(id, target());
  engines.push(engine);
  return engine;
};

/** Runs the shown tour to the end (one step). */
const finishShown = async (engine: TourEngine) => {
  await advance(500);
  engine.nextStep();
  await advance(0);
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-02T09:00:00Z'));
});

afterEach(() => {
  engines.forEach(engine => engine.dispose());
  engines = [];
  jest.useRealTimers();
});

describe('maxAutoStartsPerSession', () => {
  it('starts at most that many tours by themselves in a session', async () => {
    const engine = create({ tours: { a: tour('a'), b: tour('b') }, maxAutoStartsPerSession: 1 });
    await advance(1000);
    expect(engine.getState().tourId).toBe('a');
    await finishShown(engine);

    await advance(60 * MIN);
    expect(engine.getState().tourId).toBeNull(); // b waits for the next session
  });

  it('never holds back a tour the user starts', async () => {
    const engine = create({ tours: { a: tour('a'), b: tour('b') }, maxAutoStartsPerSession: 0 });
    await advance(1000);
    expect(engine.getState().tourId).toBeNull();

    engine.startTour('b');
    await advance(500);
    expect(engine.getState().tourId).toBe('b');
  });

  it('a new user starts a new session', async () => {
    const engine = create({
      tours: { a: tour('a'), b: tour('b') },
      maxAutoStartsPerSession: 1,
      userId: 'u1',
    });
    await advance(1000);
    await finishShown(engine);
    await advance(1000);
    expect(engine.getState().tourId).toBeNull();

    engine.setUserId('u2');
    await advance(1000);
    expect(engine.getState().tourId).toBe('a'); // u2 hasn't seen anything, and has a fresh session
  });
});

describe('autoStartCooldownMs', () => {
  it('waits the quiet gap after a tour that started by itself, then starts the next', async () => {
    const engine = create({ tours: { a: tour('a'), b: tour('b') }, autoStartCooldownMs: 10 * MIN });
    await advance(1000);
    expect(engine.getState().tourId).toBe('a');
    await finishShown(engine);

    await advance(9 * MIN);
    expect(engine.getState().tourId).toBeNull();
    await advance(1 * MIN + 1000);
    expect(engine.getState().tourId).toBe('b');
  });

  it('counts from when the tour ended, however it ended (Skip, replaced by a tour the user opened)', async () => {
    const engine = create({
      tours: { a: tour('a'), b: tour('b'), help: tour('help', { autoStart: false }) },
      autoStartCooldownMs: 10 * MIN,
    });
    await advance(1000);
    expect(engine.getState().tourId).toBe('a');

    await advance(2 * MIN);
    engine.startTour('help'); // the user opens a guide: the automatic tour is replaced
    await finishShown(engine);
    await advance(9 * MIN);
    expect(engine.getState().tourId).toBeNull(); // 9 min after a ended
    await advance(1 * MIN + 1000);
    // a was interrupted, not finished or skipped: as in 2.1 it is offered again, now after the gap.
    expect(engine.getState().tourId).toBe('a');
  });

  it('a tour the user starts does not start the quiet gap', async () => {
    const engine = create({
      tours: { a: tour('a'), help: tour('help', { autoStart: false }) },
      autoStartCooldownMs: 10 * MIN,
      autoStartDelayMs: 300,
    });
    engine.stopTour(); // nothing running yet
    engine.startTour('help');
    await finishShown(engine);
    await advance(1000);
    expect(engine.getState().tourId).toBe('a');
  });

  it('is kept across app restarts, per user', async () => {
    const { data, adapter } = memoryStorage();
    const tours = { a: tour('a'), b: tour('b') };
    const first = create({ tours, storage: adapter, userId: 'u1', autoStartCooldownMs: 10 * MIN });
    await first.loadStorage();
    await advance(1000);
    await finishShown(first);
    expect(JSON.parse(data[autoStartStateKey('u1')])).toEqual({ lastEndedAt: Date.now() });
    first.dispose();

    await advance(3 * MIN); // the app is restarted 3 minutes later
    const second = create({ tours, storage: adapter, userId: 'u1', autoStartCooldownMs: 10 * MIN });
    await second.loadStorage();
    await advance(6 * MIN);
    expect(second.getState().tourId).toBeNull();
    await advance(1 * MIN + 1000);
    expect(second.getState().tourId).toBe('b');
  });

  it('reads nothing extra from storage when no quiet gap is set', async () => {
    const { adapter } = memoryStorage();
    const engine = create({ tours: { a: tour('a') }, storage: adapter, userId: 'u1' });
    await engine.loadStorage();
    await advance(1000);
    await finishShown(engine);
    const keys = [
      ...(adapter.getItem as jest.Mock).mock.calls,
      ...(adapter.setItem as jest.Mock).mock.calls,
    ].map(([key]) => key);
    expect(keys).not.toContain(autoStartStateKey('u1'));
  });
});

describe('priority', () => {
  it('starts the most important tour first; equal ones keep the order of `tours`', async () => {
    const engine = create({
      tours: {
        tip: tour('tip'),
        leave: tour('leave', { priority: 1 }),
        dashboard: tour('dashboard', { priority: 10 }),
      },
      maxAutoStartsPerSession: 3,
    });
    const started: string[] = [];
    for (let i = 0; i < 3; i++) {
      await advance(1000);
      started.push(engine.getState().tourId!);
      await finishShown(engine);
    }
    expect(started).toEqual(['dashboard', 'leave', 'tip']);
  });
});
