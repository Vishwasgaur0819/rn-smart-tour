import { Text, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { checklistItemKey, TourEngine, userStorageKey } from '../core/TourEngine';
import type { TargetHandle } from '../core/TourEngine';
import { TourChecklist, TourProvider, TourTarget, useChecklist, useTour } from '../index';
import type { Checklist, StorageAdapter, Tour, TourApi, TourEvent } from '../index';

/**
 * A "Getting started" checklist: items ticked off when their walkthrough is completed
 * (not skipped), when the app reports the real task (`emit`), or by the app directly.
 */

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

const walkthrough = (id: string): Tour => ({
  id,
  kind: 'walkthrough',
  steps: [{ targetId: id, title: id, description: '' }],
});
const TOURS: Record<string, Tour> = {
  applyLeave: walkthrough('applyLeave'),
  submitMtp: walkthrough('submitMtp'),
};

const CHECKLIST: Checklist = {
  id: 'start',
  title: 'Getting started',
  items: [
    { id: 'leave', title: 'Apply for leave', tourId: 'applyLeave', completeOnEvent: 'leaveSubmitted' },
    {
      id: 'mtp',
      title: 'Submit your MTP',
      tourId: 'submitMtp',
      completeOnTour: false,
      completeOnEvent: 'mtpSubmitted',
    },
    { id: 'team', title: 'Review your team', when: context => !!context.isManager },
    { id: 'profile', title: 'Check your profile' },
  ],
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

let engine: TourEngine;
let events: TourEvent[];
const setup = (options: Partial<ConstructorParameters<typeof TourEngine>[0]> = {}) => {
  events = [];
  engine = new TourEngine({
    tours: TOURS,
    checklists: { start: CHECKLIST },
    onEvent: e => events.push(e),
    ...options,
  });
  engine.registerTarget('applyLeave', target());
  engine.registerTarget('submitMtp', target());
  return engine;
};
const runToEnd = async (tourId: string) => {
  engine.startTour(tourId, { force: true });
  await advance(500);
  engine.nextStep();
  await advance(0);
};
const done = (itemId: string) => engine.isChecklistItemDone('start', itemId);

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  engine?.dispose();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('engine', () => {
  it("completing an item's walkthrough ticks it off; skipping it doesn't", async () => {
    setup();
    engine.startTour('applyLeave');
    await advance(500);
    engine.stopTour(); // skipped (marked seen, not completed)
    await advance(0);
    expect(done('leave')).toBe(false);

    await runToEnd('applyLeave');
    expect(done('leave')).toBe(true);
  });

  it('the real task, reported with emit, ticks an item off — with no tour running', async () => {
    setup();
    engine.emit('mtpSubmitted');
    await advance(0);
    expect(done('mtp')).toBe(true);
  });

  it('completeOnTour: false — only the real task counts', async () => {
    setup();
    await runToEnd('submitMtp');
    expect(done('mtp')).toBe(false);
  });

  it('the app can tick an item off directly', () => {
    setup();
    engine.completeChecklistItem('start', 'profile');
    expect(done('profile')).toBe(true);
  });

  it('ignores unknown checklists and items', () => {
    setup();
    engine.completeChecklistItem('start', 'nope');
    engine.completeChecklistItem('nope', 'profile');
    expect(engine.getState().seen).toEqual({});
  });

  it('keeps progress per user, with the seen tours', async () => {
    const { data, adapter } = memoryStorage();
    setup({ storage: adapter, userId: 'u1' });
    await engine.loadStorage();
    engine.completeChecklistItem('start', 'profile');
    await advance(0);
    expect(JSON.parse(data[userStorageKey('u1')])).toMatchObject({
      [checklistItemKey('start', 'profile')]: true,
    });

    engine.setUserId('u2');
    await advance(0);
    expect(done('profile')).toBe(false);
  });

  it('a task reported before the progress has loaded is not lost', async () => {
    const { adapter } = memoryStorage();
    setup({ storage: adapter, userId: 'u1' });
    engine.emit('leaveSubmitted'); // before loadStorage
    await engine.loadStorage();
    await advance(0);
    expect(done('leave')).toBe(true);
  });

  it('reports each item, and the whole checklist when the last one is done', async () => {
    setup(); // not a manager: 3 items shown
    engine.completeChecklistItem('start', 'profile');
    engine.emit('leaveSubmitted');
    engine.emit('mtpSubmitted');
    await advance(0);
    expect(
      events.map(e => [e.type, e.tourId, e.tourKind, (e as any).itemId, (e as any).done, (e as any).total]),
    ).toEqual([
      ['checklist_item_completed', 'start', 'checklist', 'profile', 1, 3],
      ['checklist_item_completed', 'start', 'checklist', 'leave', 2, 3],
      ['checklist_item_completed', 'start', 'checklist', 'mtp', 3, 3],
      ['checklist_completed', 'start', 'checklist', undefined, undefined, 3],
    ]);
    expect(
      events.find(e => e.type === 'checklist_item_completed' && (e as any).itemId === 'leave'),
    ).toMatchObject({
      trigger: 'event',
    });
  });

  it('items with `when` count only when it passes, and follow context changes', () => {
    setup();
    expect(engine.getChecklistItems('start').map(i => i.id)).toEqual(['leave', 'mtp', 'profile']);
    const before = engine.getState().contextRevision;
    engine.setOptions({ context: { isManager: true } });
    expect(engine.getState().contextRevision).toBe(before + 1);
    expect(engine.getChecklistItems('start').map(i => i.id)).toEqual(['leave', 'mtp', 'team', 'profile']);
  });

  it('dismiss hides it for good (reported); reset clears progress and shows it again', () => {
    setup();
    engine.completeChecklistItem('start', 'profile');
    engine.dismissChecklist('start');
    expect(events[events.length - 1]).toMatchObject({ type: 'checklist_dismissed', done: 1, total: 3 });
    engine.resetChecklist('start');
    expect(engine.getState().seen).toEqual({});
  });
});

describe('UI', () => {
  let api: TourApi;
  const Probe = () => {
    api = useTour();
    return null;
  };

  beforeEach(() => {
    jest.spyOn(View.prototype as any, 'measureInWindow').mockImplementation((cb: any) => cb(10, 20, 100, 40));
  });

  const app = (extra?: React.ReactNode) => (
    <TourProvider tours={TOURS} checklists={{ start: CHECKLIST }}>
      <TourChecklist id="start" />
      <TourTarget name="applyLeave">
        <Text>Leave</Text>
      </TourTarget>
      {extra}
      <Probe />
    </TourProvider>
  );

  it('shows the items and progress; tapping an item starts its walkthrough; Hide hides it', async () => {
    render(app());
    expect(screen.getByText('Getting started')).toBeTruthy();
    expect(screen.getByText('0 of 3 done')).toBeTruthy();

    fireEvent.press(screen.getByText('Apply for leave'));
    expect(api.activeTour?.id).toBe('applyLeave');
    await act(() => advance(500));
    act(() => api.nextStep()); // completed
    await act(() => advance(0));
    expect(screen.getByText('1 of 3 done')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Hide checklist'));
    expect(screen.queryByText('Getting started')).toBeNull();
  });

  it('shows nothing until the progress has loaded', async () => {
    const { adapter } = memoryStorage();
    render(
      <TourProvider tours={TOURS} checklists={{ start: CHECKLIST }} storageAdapter={adapter}>
        <TourChecklist id="start" />
      </TourProvider>,
    );
    expect(screen.queryByText('Getting started')).toBeNull();
    await act(() => advance(0));
    expect(screen.getByText('Getting started')).toBeTruthy();
  });

  it("useChecklist doesn't re-render while a tour moves from step to step", async () => {
    let renders = 0;
    const Card = () => {
      renders++;
      const { done: doneCount } = useChecklist('start');
      return <Text>{doneCount}</Text>;
    };
    const tours: Record<string, Tour> = {
      ...TOURS,
      long: {
        id: 'long',
        steps: [
          { targetId: 'applyLeave', title: '1', description: '' },
          { title: '2', description: '' },
          { targetId: 'applyLeave', title: '3', description: '' },
        ],
      },
    };
    render(
      <TourProvider tours={tours} checklists={{ start: CHECKLIST }}>
        <Card />
        <TourTarget name="applyLeave">
          <Text>Leave</Text>
        </TourTarget>
        <Probe />
      </TourProvider>,
    );
    const before = renders;
    act(() => api.startTour('long'));
    await act(() => advance(500));
    act(() => api.nextStep());
    await act(() => advance(500));
    act(() => api.nextStep());
    await act(() => advance(500));
    expect(renders).toBe(before);
  });
});
