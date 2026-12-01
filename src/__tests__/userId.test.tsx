import { act, render } from '@testing-library/react-native';
import { createTourController, TourProvider, useTour } from '../index';
import type { StorageAdapter, TourApi } from '../index';
import { MIGRATED_KEY, STORAGE_KEY, userStorageKey } from '../core/TourEngine';

const TOURS = { help: { id: 'help', steps: [{ title: 'Help', description: '' }] } };

let api: TourApi;
const Probe = () => {
  api = useTour();
  return null;
};

const memoryStorage = (initial: Record<string, string>) => {
  const data = { ...initial };
  const adapter: StorageAdapter = {
    getItem: jest.fn(async (key: string) => data[key] ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      data[key] = value;
    }),
  };
  return { data, adapter };
};

const flush = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

const SEEN_BY_A = {
  [MIGRATED_KEY]: '1',
  [STORAGE_KEY]: JSON.stringify({ device: true }),
  [userStorageKey('a')]: JSON.stringify({ help: true }),
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('TourProvider userId', () => {
  it('loads the user’s seen tours on mount (the device ones are never read)', async () => {
    const { adapter } = memoryStorage(SEEN_BY_A);
    render(
      <TourProvider tours={TOURS} storageAdapter={adapter} userId="a">
        <Probe />
      </TourProvider>,
    );
    await flush();

    expect(api.seenTours).toEqual({ help: true });
    expect(adapter.getItem).not.toHaveBeenCalledWith(STORAGE_KEY);
  });

  it('switches seen tours when the prop changes (sign-out, then another user)', async () => {
    const { adapter } = memoryStorage(SEEN_BY_A);
    const tree = (userId: string | null) => (
      <TourProvider tours={TOURS} storageAdapter={adapter} userId={userId}>
        <Probe />
      </TourProvider>
    );
    const view = render(tree('a'));
    await flush();
    expect(api.seenTours).toEqual({ help: true });

    view.rerender(tree(null));
    await flush();
    expect(api.seenTours).toEqual({ device: true });

    view.rerender(tree('b'));
    await flush();
    expect(api.seenTours).toEqual({});
  });

  it('useTour().setUserId switches too', async () => {
    const { adapter } = memoryStorage(SEEN_BY_A);
    render(
      <TourProvider tours={TOURS} storageAdapter={adapter}>
        <Probe />
      </TourProvider>,
    );
    await flush();
    expect(api.seenTours).toEqual({ device: true });

    act(() => api.setUserId('a'));
    await flush();
    expect(api.seenTours).toEqual({ help: true });
  });

  it('with a controller, keeps the controller’s user unless the prop is passed', async () => {
    const { adapter } = memoryStorage(SEEN_BY_A);
    const controller = createTourController({ tours: TOURS, storageAdapter: adapter, userId: 'a' });
    render(
      <TourProvider controller={controller}>
        <Probe />
      </TourProvider>,
    );
    await flush();
    expect(api.seenTours).toEqual({ help: true });

    act(() => controller.setUserId('b'));
    await flush();
    expect(controller.getState().seen).toEqual({});
  });
});
