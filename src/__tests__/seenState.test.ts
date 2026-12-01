import { MIGRATED_KEY, STORAGE_KEY, TourEngine, userStorageKey } from '../core/TourEngine';
import type { TargetHandle } from '../core/TourEngine';
import type { StorageAdapter, Tour, TourEvent } from '../types';

const handle = (): TargetHandle => ({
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
  steps: [{ targetId: 'a', title: id, description: '' }],
  ...extra,
});

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

/** In-memory storage; `data` is what is stored. */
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

const stored = (data: Record<string, string>, key: string) => (data[key] ? JSON.parse(data[key]) : undefined);

let engine: TourEngine;
let events: TourEvent[];
const setup = (options: ConstructorParameters<typeof TourEngine>[0]) => {
  events = [];
  engine = new TourEngine({ missingTargetTimeoutMs: 1000, onEvent: e => events.push(e), ...options });
  engine.registerTarget('a', handle());
  return engine;
};

/** Runs the one-step tour to the end (marks it seen). */
const complete = async (tourId: string) => {
  engine.startTour(tourId, { force: true });
  await advance(500);
  expect(engine.getState().presented?.tourId).toBe(tourId);
  engine.nextStep();
  await advance(0);
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  engine?.dispose();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('tour versions', () => {
  it('stores the version seen, or true for a tour without one', async () => {
    const { data, adapter } = memoryStorage();
    setup({ tours: { plain: tour('plain'), v3: tour('v3', { version: 3 }) }, storage: adapter });
    await engine.loadStorage();

    await complete('plain');
    await complete('v3');

    expect(stored(data, STORAGE_KEY)).toEqual({ plain: true, v3: 3 });
    expect(engine.getState().seen).toEqual({ plain: true, v3: true });
  });

  it('counts a tour seen before versions existed as version 1', async () => {
    const { adapter } = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ one: true, two: true }) });
    setup({
      tours: { one: tour('one', { version: 1 }), two: tour('two', { version: 2 }) },
      storage: adapter,
    });
    await engine.loadStorage();

    expect(engine.getState().seen).toEqual({ one: true });
  });

  it('shows a tour again (auto-start) once its version is raised', async () => {
    const { adapter } = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ intro: 1 }) });
    setup({ tours: { intro: tour('intro', { version: 1, autoStart: true }) }, storage: adapter });
    await engine.loadStorage();
    await advance(1000);
    expect(engine.getState().tourId).toBeNull(); // version 1 seen

    engine.setOptions({ tours: { intro: tour('intro', { version: 2, autoStart: true }) } });
    expect(engine.getState().seen.intro).toBeUndefined();
    await advance(1000);
    expect(engine.getState().tourId).toBe('intro');
  });

  it('keeps seen entries of tours that are not in `tours` (e.g. another role)', async () => {
    const { adapter } = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ other: 4, old: true }) });
    setup({ tours: {}, storage: adapter });
    await engine.loadStorage();

    expect(engine.getState().seen).toEqual({ other: true, old: true });
  });

  it('ignores stored values that are not true or a number', async () => {
    const { adapter } = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ a: false, b: 'x', c: 2 }) });
    setup({ tours: {}, storage: adapter });
    await engine.loadStorage();

    expect(engine.getState().seen).toEqual({ c: true });
  });

  it('resetTour forgets the version seen', async () => {
    const { data, adapter } = memoryStorage();
    setup({ tours: { v: tour('v', { version: 2 }) }, storage: adapter });
    await engine.loadStorage();
    await complete('v');

    engine.resetTour('v');
    await advance(0);

    expect(engine.getState().seen).toEqual({});
    expect(stored(data, STORAGE_KEY)).toEqual({});
  });
});

describe('per-user seen tours', () => {
  const TOURS = { intro: tour('intro', { autoStart: true }), help: tour('help') };

  it('reads and writes the user’s own key, never the device one', async () => {
    const { data, adapter } = memoryStorage({ [MIGRATED_KEY]: '1' });
    setup({ tours: TOURS, storage: adapter, userId: 'u1' });
    await engine.loadStorage();

    await complete('help');

    expect(stored(data, userStorageKey('u1'))).toEqual({ help: true });
    expect(data[STORAGE_KEY]).toBeUndefined();
  });

  it('gives the device’s seen tours to the first user only', async () => {
    const { data, adapter } = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ help: true }) });
    setup({ tours: TOURS, storage: adapter, userId: 'first' });
    await engine.loadStorage();

    expect(engine.getState().seen).toEqual({ help: true });
    expect(stored(data, userStorageKey('first'))).toEqual({ help: true });
    expect(data[MIGRATED_KEY]).toBe('1');
    expect(stored(data, STORAGE_KEY)).toEqual({ help: true }); // left as it was

    engine.setUserId('second');
    await advance(0);

    expect(engine.getState().seen).toEqual({});
    expect(data[userStorageKey('second')]).toBeUndefined();
  });

  it('marks the device as migrated even when it had nothing seen', async () => {
    const { data, adapter } = memoryStorage();
    setup({ tours: TOURS, storage: adapter, userId: 'u1' });
    await engine.loadStorage();

    expect(data[MIGRATED_KEY]).toBe('1');
    expect(data[userStorageKey('u1')]).toBeUndefined();
  });

  it('still gives the first user the device’s seen tours if saving the copy fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { adapter } = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ help: true }) });
    adapter.setItem = jest.fn(() => {
      throw new Error('disk full');
    });
    setup({ tours: TOURS, storage: adapter, userId: 'u1' });
    await engine.loadStorage();

    expect(engine.getState().seen).toEqual({ help: true });
    expect(error).toHaveBeenCalledWith('[rn-smart-tour] failed to save storage', expect.any(Error));
  });

  it('switching user ends the running tour unseen and loads the new user’s tours', async () => {
    const { data, adapter } = memoryStorage({
      [MIGRATED_KEY]: '1',
      [userStorageKey('b')]: JSON.stringify({ help: true }),
    });
    setup({ tours: TOURS, storage: adapter, userId: 'a' });
    await engine.loadStorage();
    await advance(1000);
    expect(engine.getState().tourId).toBe('intro'); // auto-started for user a

    engine.setUserId('b');
    expect(engine.getState().tourId).toBeNull();
    expect(events.map(e => e.type)).toContain('tour_exited');
    await advance(0);

    expect(engine.getState().seen).toEqual({ help: true });
    expect(data[userStorageKey('a')]).toBeUndefined(); // intro wasn't marked seen for a
    await advance(1000);
    expect(engine.getState().tourId).toBe('intro'); // b hasn't seen it either
  });

  it('lets tours stopped for one user auto-start for the next', async () => {
    const { adapter } = memoryStorage({ [MIGRATED_KEY]: '1' });
    setup({ tours: TOURS, storage: adapter, userId: 'a' });
    await engine.loadStorage();
    await advance(1000);
    engine.stopTour(false); // not seen, but not auto-started again this session…
    await advance(1000);
    expect(engine.getState().tourId).toBeNull();

    engine.setUserId('b'); // …for this user
    await advance(1000);
    expect(engine.getState().tourId).toBe('intro');
  });

  it('applies only the latest user when the user changes during a load', async () => {
    const pending: Record<string, (value: string | null) => void> = {};
    const adapter: StorageAdapter = {
      getItem: jest.fn(key => new Promise<string | null>(resolve => (pending[key] = resolve))),
      setItem: jest.fn(),
    };
    setup({ tours: TOURS, storage: adapter, userId: 'slow' });
    const firstLoad = engine.loadStorage();

    engine.setUserId('fast');
    pending[userStorageKey('fast')](JSON.stringify({ help: true }));
    await advance(0);
    expect(engine.getState()).toMatchObject({ storageReady: true, seen: { help: true } });

    // The first user's data arrives late and must not replace it.
    pending[userStorageKey('slow')](JSON.stringify({ intro: true }));
    await firstLoad;
    expect(engine.getState().seen).toEqual({ help: true });
  });

  it('runs a startTour made during the switch once the new user is loaded', async () => {
    const { adapter } = memoryStorage({
      [MIGRATED_KEY]: '1',
      [userStorageKey('a')]: JSON.stringify({}),
      [userStorageKey('b')]: JSON.stringify({ intro: true }),
    });
    setup({ tours: TOURS, storage: adapter, userId: 'a' });
    await engine.loadStorage();

    engine.setUserId('b');
    engine.startTour('help');
    expect(engine.getState()).toMatchObject({ storageReady: false, tourId: null }); // waits for b
    await advance(500);
    expect(engine.getState()).toMatchObject({ seen: { intro: true }, tourId: 'help' });
  });

  it('applies the user set before the first load to that load', async () => {
    const { adapter } = memoryStorage({
      [MIGRATED_KEY]: '1',
      [userStorageKey('late')]: JSON.stringify({ help: true }),
    });
    setup({ tours: TOURS, storage: adapter });
    engine.setUserId('late');
    expect(adapter.getItem).not.toHaveBeenCalled();
    await engine.loadStorage();

    expect(engine.getState().seen).toEqual({ help: true });
    expect(adapter.getItem).not.toHaveBeenCalledWith(STORAGE_KEY);
  });

  it('going back to no user uses the device’s seen tours', async () => {
    const { adapter } = memoryStorage({
      [MIGRATED_KEY]: '1',
      [STORAGE_KEY]: JSON.stringify({ intro: true }),
    });
    setup({ tours: TOURS, storage: adapter, userId: 'u1' });
    await engine.loadStorage();
    expect(engine.getState().seen).toEqual({});

    engine.setUserId(null);
    await advance(0);
    expect(engine.getState().seen).toEqual({ intro: true });
  });

  it('does nothing when the user is the same', async () => {
    const { adapter } = memoryStorage({ [MIGRATED_KEY]: '1' });
    setup({ tours: TOURS, storage: adapter, userId: 'u1' });
    await engine.loadStorage();
    await advance(1000);
    const calls = (adapter.getItem as jest.Mock).mock.calls.length;

    engine.setUserId('u1');

    expect(engine.getState().tourId).toBe('intro');
    expect((adapter.getItem as jest.Mock).mock.calls.length).toBe(calls);
  });

  it('without storage, a new user starts with nothing seen', async () => {
    setup({ tours: TOURS, userId: 'a' });
    await complete('help');
    expect(engine.getState().seen).toEqual({ help: true });

    engine.setUserId('b');
    expect(engine.getState().seen).toEqual({});
  });
});

describe('event ids', () => {
  it('gives every event its own eventId', async () => {
    setup({ tours: { t: tour('t') } });
    await complete('t');

    const ids = events.map(e => e.eventId);
    expect(ids.length).toBeGreaterThanOrEqual(3); // started, step_shown, completed
    ids.forEach(id => expect(id).toEqual(expect.any(String)));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(events[0].runId);
  });
});
