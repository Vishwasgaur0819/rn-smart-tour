import type { TargetMeasurement as Rect, TourStep } from '../types';

/** Gap (pts) between the target highlight and the tooltip card. */
const TOOLTIP_GAP = 10;
/** Minimum distance between the card and the screen edges. */
const EDGE_PADDING = 16;
/** Space kept between the card and a safe-area inset (status bar, home indicator). */
const SAFE_AREA_GAP = 8;
/** Narrowest card worth showing beside a target for 'left' / 'right'; otherwise it goes above/below. */
const MIN_SIDE_WIDTH = 160;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export interface TooltipPlacement {
  left: number;
  top: number;
  width: number;
}

/**
 * Where to put the tooltip card. Uses the card's measured height, prefers the
 * step's `position`, and flips to the other side when it doesn't fit. Without a
 * target rect (a centred step) the card goes in the middle of the screen.
 *
 * `screenWidth` × `screenHeight` is the area the user sees (the window); `areaLeft` /
 * `areaTop` is where it starts in the layer's coordinates. They are 0 unless the layer
 * starts above or left of the window — e.g. under an Android status bar when the app
 * isn't edge-to-edge — so the card stays clear of the part hidden behind the bar.
 */
export function placeTooltip({
  rect,
  cardHeight,
  screenWidth,
  screenHeight,
  position = 'bottom',
  width,
  areaLeft = 0,
  areaTop = 0,
  safeTop = 0,
  safeBottom = 0,
}: {
  rect: Rect | null;
  cardHeight: number;
  screenWidth: number;
  screenHeight: number;
  position?: TourStep['position'];
  width: number;
  areaLeft?: number;
  areaTop?: number;
  /** Safe-area insets of the window (status bar / notch, home indicator): the card stays clear of them. */
  safeTop?: number;
  safeBottom?: number;
}): TooltipPlacement {
  const cardWidth = Math.min(width, screenWidth - EDGE_PADDING * 2);
  const topClearance = Math.max(EDGE_PADDING, safeTop + SAFE_AREA_GAP);
  const bottomClearance = Math.max(EDGE_PADDING, safeBottom + SAFE_AREA_GAP);
  const minTop = areaTop + topClearance;
  const maxTop = areaTop + screenHeight - bottomClearance - cardHeight;
  const bottomEdge = areaTop + screenHeight;
  const rightEdge = areaLeft + screenWidth;

  if (!rect) {
    return {
      left: areaLeft + (screenWidth - cardWidth) / 2,
      top: clamp(areaTop + (screenHeight - cardHeight) / 2, minTop, maxTop),
      width: cardWidth,
    };
  }
  const centeredTop = clamp(rect.y + rect.height / 2 - cardHeight / 2, minTop, maxTop);

  if (position === 'left' || position === 'right') {
    const room =
      position === 'left'
        ? rect.x - areaLeft - TOOLTIP_GAP - EDGE_PADDING
        : rightEdge - (rect.x + rect.width) - TOOLTIP_GAP - EDGE_PADDING;
    if (room >= Math.min(cardWidth, MIN_SIDE_WIDTH)) {
      const sideWidth = Math.min(cardWidth, room);
      return {
        left: position === 'left' ? rect.x - TOOLTIP_GAP - sideWidth : rect.x + rect.width + TOOLTIP_GAP,
        top: centeredTop,
        width: sideWidth,
      };
    }
    // Not enough room beside the target: fall through to below/above.
  }

  const below = rect.y + rect.height + TOOLTIP_GAP;
  const above = rect.y - TOOLTIP_GAP - cardHeight;
  const fitsBelow = below + cardHeight <= bottomEdge - bottomClearance;
  const fitsAbove = above >= minTop;

  let top: number;
  if (position === 'top') {
    top = fitsAbove ? above : fitsBelow ? below : NaN;
  } else {
    top = fitsBelow ? below : fitsAbove ? above : NaN;
  }
  if (Number.isNaN(top)) {
    // Fits neither way (e.g. a very tall target): use the roomier side, kept on screen.
    const roomBelow = bottomEdge - (rect.y + rect.height);
    const roomAbove = rect.y - areaTop;
    top = clamp(roomBelow >= roomAbove ? below : above, minTop, maxTop);
  }

  return {
    left: clamp(
      rect.x + rect.width / 2 - cardWidth / 2,
      areaLeft + EDGE_PADDING,
      rightEdge - cardWidth - EDGE_PADDING,
    ),
    top,
    width: cardWidth,
  };
}
