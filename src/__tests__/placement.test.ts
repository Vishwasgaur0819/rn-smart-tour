import { placeTooltip } from '../react/placement';

const screen = { screenWidth: 400, screenHeight: 800 };
const base = { ...screen, width: 280, cardHeight: 120 };

describe('placeTooltip', () => {
  it('puts the card below the target by default, centered on it', () => {
    const p = placeTooltip({ ...base, rect: { x: 150, y: 100, width: 100, height: 40 } });
    expect(p).toEqual({ left: 60, top: 150, width: 280 });
  });

  it('flips above when there is no room below', () => {
    const p = placeTooltip({ ...base, rect: { x: 150, y: 700, width: 100, height: 40 } });
    expect(p.top).toBe(700 - 10 - 120);
  });

  it("'top' goes above, and flips below when there is no room above", () => {
    expect(
      placeTooltip({ ...base, position: 'top', rect: { x: 0, y: 400, width: 50, height: 40 } }).top,
    ).toBe(270);
    expect(placeTooltip({ ...base, position: 'top', rect: { x: 0, y: 50, width: 50, height: 40 } }).top).toBe(
      100,
    );
  });

  it('keeps the card on screen horizontally', () => {
    expect(placeTooltip({ ...base, rect: { x: 0, y: 100, width: 20, height: 20 } }).left).toBe(16);
    expect(placeTooltip({ ...base, rect: { x: 380, y: 100, width: 20, height: 20 } }).left).toBe(
      400 - 280 - 16,
    );
  });

  it('never makes the card wider than the screen allows', () => {
    expect(placeTooltip({ ...base, width: 1000, rect: { x: 0, y: 0, width: 10, height: 10 } }).width).toBe(
      368,
    );
  });

  it("'left' / 'right' place the card beside the target, vertically centered", () => {
    const right = placeTooltip({
      ...base,
      position: 'right',
      rect: { x: 20, y: 300, width: 40, height: 40 },
    });
    expect(right).toEqual({ left: 70, top: 260, width: 280 });
    const left = placeTooltip({ ...base, position: 'left', rect: { x: 340, y: 300, width: 40, height: 40 } });
    expect(left).toEqual({ left: 340 - 10 - 280, top: 260, width: 280 });
  });

  it("'left' / 'right' fall back to below when there is no room beside the target", () => {
    const p = placeTooltip({ ...base, position: 'left', rect: { x: 40, y: 300, width: 40, height: 40 } });
    expect(p.top).toBe(350);
  });

  it('fits neither above nor below: uses the roomier side and stays on screen', () => {
    const p = placeTooltip({ ...base, rect: { x: 0, y: 60, width: 400, height: 680 } });
    expect(p.top).toBeGreaterThanOrEqual(16);
    expect(p.top + 120).toBeLessThanOrEqual(800 - 16);
  });
});

describe('placeTooltip when the layer starts above the window (not edge-to-edge Android)', () => {
  // Measured in Expo Go on Android: the layer starts 24 pt above the window (behind the
  // status bar); the window is 757 pt tall. Rects are in the layer's coordinates.
  const area = { screenWidth: 393, screenHeight: 757, width: 280, cardHeight: 175, areaTop: 24 };

  it('keeps the card clear of the hidden strip when it fits neither above nor below', () => {
    const p = placeTooltip({ ...area, rect: { x: 20, y: 165 + 24, width: 353, height: 420 } });
    expect(p.top).toBeGreaterThanOrEqual(24 + 16);
    expect(p.top + 175).toBeLessThanOrEqual(24 + 757 - 16);
  });

  it("doesn't count the hidden strip as room above the target", () => {
    // 150 pt of the window above the target: enough for neither 175 + 10 above...
    const p = placeTooltip({
      ...area,
      position: 'top',
      rect: { x: 20, y: 150 + 24, width: 353, height: 40 },
    });
    expect(p.top).toBe(150 + 24 + 40 + 10); // ...so it goes below
  });

  it('uses the whole window below the target', () => {
    const p = placeTooltip({
      ...area,
      rect: { x: 20, y: 24 + 757 - 16 - 175 - 10 - 40, width: 100, height: 40 },
    });
    expect(p.top).toBe(24 + 757 - 16 - 175); // just fits below
  });

  it('centres a step without a target in the window', () => {
    const p = placeTooltip({ ...area, rect: null });
    expect(p.top).toBe(24 + (757 - 175) / 2);
  });

  it('changes nothing when the layer starts at the window (areaTop 0)', () => {
    const rect = { x: 150, y: 100, width: 100, height: 40 };
    expect(placeTooltip({ ...base, rect, areaTop: 0, areaLeft: 0 })).toEqual(placeTooltip({ ...base, rect }));
  });
});

describe('placeTooltip with safe-area insets', () => {
  const phone = { screenWidth: 402, screenHeight: 874, width: 280, cardHeight: 166 };
  // A tall target: the card fits neither above nor below and is pushed to an edge.
  const tall = { x: 20, y: 70, width: 362, height: 640 };

  it('keeps the card 8 pt below a status bar / Dynamic Island inset', () => {
    const p = placeTooltip({ ...phone, rect: { ...tall, y: 60 }, position: 'top', safeTop: 59 });
    expect(p.top).toBeGreaterThanOrEqual(59 + 8);
  });

  it("doesn't put the card above the target when that would cover the status bar", () => {
    // 200 pt above the target: enough for 166 + 10 under a 16 pt margin, not under a 59 pt bar.
    const p = placeTooltip({
      ...phone,
      position: 'top',
      rect: { x: 20, y: 200, width: 100, height: 40 },
      safeTop: 59,
    });
    expect(p.top).toBe(200 + 40 + 10);
  });

  it('keeps clear of the home indicator at the bottom', () => {
    const p = placeTooltip({
      ...phone,
      rect: { x: 20, y: 874 - 34 - 8 - 166 - 10 - 40 + 1, width: 100, height: 40 },
      safeBottom: 34,
    });
    expect(p.top + 166).toBeLessThanOrEqual(874 - 34 - 8); // flipped above instead of touching it
  });

  it('a small inset never brings the card closer than the 16 pt margin', () => {
    const p = placeTooltip({ ...phone, rect: null, cardHeight: 874, safeTop: 2 });
    expect(p.top).toBe(16);
  });
});
