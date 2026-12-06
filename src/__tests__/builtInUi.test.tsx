import { Dimensions, Text, View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { TourHotspot, TourProvider, TourTarget, useTour, useTourState } from '../index';
import type { Tour, TourApi } from '../index';

/**
 * The built-in UI's controls can be found by testID (for an app's end-to-end tests),
 * and a hotspot's touch area can be made smaller for crowded layouts.
 */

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

const TOURS: Record<string, Tour> = {
  t: {
    id: 't',
    steps: [
      { targetId: 'a', title: 'A', description: '' },
      { targetId: 'a', title: 'B', description: '' },
    ],
  },
  w: {
    id: 'w',
    kind: 'walkthrough',
    title: 'Walk',
    steps: [{ targetId: 'gone', title: 'Missing', description: '', onMissingTarget: 'pause' }],
  },
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 400, height: 800, scale: 2, fontScale: 1 });
  jest.spyOn(View.prototype as any, 'measureInWindow').mockImplementation((cb: any) => cb(40, 200, 120, 40));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const app = (hitSlop?: number | { top: number; bottom: number; left: number; right: number }) => (
  <TourProvider tours={TOURS} missingTargetTimeoutMs={500}>
    <TourHotspot id="new" title="New" description="Something new." hitSlop={hitSlop}>
      <TourTarget name="a">
        <Text>A</Text>
      </TourTarget>
    </TourHotspot>
    <Probe />
  </TourProvider>
);

const dot = () => screen.getByTestId('rn-smart-tour-hotspot-new');

describe('hotspot touch area', () => {
  it('is 44 × 44 pt by default (12 pt around the 20 pt dot area)', async () => {
    render(app());
    await advance(0);
    expect(dot().props.hitSlop).toBe(12);
  });

  it('can be made smaller, also per side', async () => {
    const view = render(app(4));
    await advance(0);
    expect(dot().props.hitSlop).toBe(4);

    const insets = { top: 2, bottom: 8, left: 0, right: 6 };
    view.rerender(app(insets));
    await advance(0);
    expect(dot().props.hitSlop).toEqual(insets);
  });
});

describe('built-in controls have testIDs', () => {
  it('tooltip: Next, Back, Skip', async () => {
    render(app());
    act(() => api.startTour('t'));
    await advance(600);
    expect(screen.queryByTestId('rn-smart-tour-back')).toBeNull(); // first step

    fireEvent.press(screen.getByTestId('rn-smart-tour-next'));
    await advance(600);
    expect(api.currentStepIndex).toBe(1);

    fireEvent.press(screen.getByTestId('rn-smart-tour-back'));
    await advance(600);
    expect(api.currentStepIndex).toBe(0);

    fireEvent.press(screen.getByTestId('rn-smart-tour-skip'));
    await advance(0);
    expect(api.activeTour).toBeNull();
  });

  it('tip: Got it', async () => {
    render(app());
    await advance(0);
    fireEvent.press(dot());
    await advance(0);
    expect(tipOpen).toBe(true);
    fireEvent.press(screen.getByTestId('rn-smart-tour-tip-got-it'));
    await advance(0);
    expect(tipOpen).toBe(false);
  });

  it('resume chip: Resume and Dismiss', async () => {
    render(app());
    act(() => api.startTour('w'));
    await advance(1500); // its element never shows: the walkthrough pauses
    expect(screen.getByTestId('rn-smart-tour-resume')).toBeTruthy();

    fireEvent.press(screen.getByTestId('rn-smart-tour-resume-dismiss'));
    await advance(0);
    expect(api.activeTour).toBeNull();
    expect(screen.queryByTestId('rn-smart-tour-resume')).toBeNull();
  });
});
