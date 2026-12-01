import { Dimensions, findNodeHandle } from 'react-native';
import type { TargetMeasurement as Rect, VisibleInsets } from '../types';

/** A native call that never answers (e.g. the view unmounted) resolves to null after this. */
const MEASURE_TIMEOUT_MS = 500;

/** Threshold in points — ignore sub-pixel drift. */
const POSITION_THRESHOLD = 1;

export const isSameRect = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) <= POSITION_THRESHOLD &&
  Math.abs(a.y - b.y) <= POSITION_THRESHOLD &&
  Math.abs(a.width - b.width) <= POSITION_THRESHOLD &&
  Math.abs(a.height - b.height) <= POSITION_THRESHOLD;

/**
 * Whether any part of `rect` (window coordinates) is inside the window. A target that
 * is mounted and in an active scope can still be entirely off screen, e.g. in a closed
 * drawer (kept mounted beside the screen) or a screen slid away: it doesn't count.
 */
export function isOnScreen(rect: Rect): boolean {
  const { width, height } = Dimensions.get('window');
  if (!(width > 0 && height > 0)) return true; // window size unknown: don't block
  return rect.x + rect.width > 0 && rect.y + rect.height > 0 && rect.x < width && rect.y < height;
}

export const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

function withTimeout<T>(run: (resolve: (value: T | null) => void) => void): Promise<T | null> {
  return new Promise(resolve => {
    let settled = false;
    const done = (value: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), MEASURE_TIMEOUT_MS);
    try {
      run(done);
    } catch {
      done(null);
    }
  });
}

/** Window-relative rect of a host view, or null if it is not measurable or has no size. */
export function measureInWindow(ref: any): Promise<Rect | null> {
  if (typeof ref?.measureInWindow !== 'function') return Promise.resolve(null);
  return withTimeout<Rect>(done =>
    ref.measureInWindow((x: number, y: number, width: number, height: number) =>
      done(width > 0 && height > 0 ? { x, y, width, height } : null),
    ),
  );
}

/** Rect of `ref` relative to `relativeTo` (a native ref, or a node handle on older React Native). */
export function measureLayout(ref: any, relativeTo: any): Promise<Rect | null> {
  if (typeof ref?.measureLayout !== 'function' || relativeTo == null) return Promise.resolve(null);
  return withTimeout<Rect>(done =>
    ref.measureLayout(
      relativeTo,
      (x: number, y: number, width: number, height: number) => done({ x, y, width, height }),
      () => done(null),
    ),
  );
}

/**
 * Measures every frame until the rect stops changing for `frames` frames in a row
 * (or `maxMs` passes), so a target that is still moving is not shown mid-way.
 */
export async function measureStable(
  ref: any,
  { frames = 3, maxMs = 600, isCancelled }: { frames?: number; maxMs?: number; isCancelled: () => boolean },
): Promise<Rect | null> {
  const start = Date.now();
  let last = await measureInWindow(ref);
  let stableFrames = 0;

  while (stableFrames < frames && Date.now() - start < maxMs) {
    await nextFrame();
    if (isCancelled()) return null;
    const next = await measureInWindow(ref);
    stableFrames = last && next && isSameRect(last, next) ? stableFrames + 1 : 0;
    last = next;
  }
  return last;
}

/**
 * The ScrollView behind a scroll container ref. FlatList / SectionList expose it
 * through getNativeScrollRef / getScrollResponder; a ScrollView is used as-is.
 */
function resolveScrollView(ref: any): any {
  if (!ref) return null;
  if (typeof ref.scrollTo === 'function') return ref;
  const inner = ref.getNativeScrollRef?.() ?? ref.getScrollResponder?.();
  return typeof inner?.scrollTo === 'function' ? inner : null;
}

/**
 * Scrolls `target` into the middle of the scroll container if it is not fully
 * visible. Returns true if a scroll was started.
 */
/** The overlap of two rects, or null if they don't overlap. */
export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

/** The window as a rect (window coordinates), or null if its size is unknown. */
export function windowRect(): Rect | null {
  const { width, height } = Dimensions.get('window');
  return width > 0 && height > 0 ? { x: 0, y: 0, width, height } : null;
}

/**
 * The visible area of a scroll container (window coordinates): what it shows of its
 * content. A ScrollView, FlatList or SectionList ref; null if it can't be measured.
 */
export async function measureViewport(scrollRef: any, insets?: VisibleInsets): Promise<Rect | null> {
  const scrollView = resolveScrollView(scrollRef);
  if (!scrollView) return null;
  const viewport = await measureInWindow(scrollView.getNativeScrollRef?.() ?? scrollView);
  return viewport && applyInsets(viewport, insets);
}

/** `rect` without the edges `insets` cover; null if nothing is left. */
export function applyInsets(rect: Rect, insets?: VisibleInsets): Rect | null {
  if (!insets) return rect;
  const top = insets.top ?? 0;
  const left = insets.left ?? 0;
  const width = rect.width - left - (insets.right ?? 0);
  const height = rect.height - top - (insets.bottom ?? 0);
  return width > 0 && height > 0 ? { x: rect.x + left, y: rect.y + top, width, height } : null;
}

export async function scrollIntoView(
  target: any,
  scrollRef: any,
  {
    horizontal = false,
    padding = 16,
    animated = true,
    insets,
  }: { horizontal?: boolean; padding?: number; animated?: boolean; insets?: VisibleInsets } = {},
): Promise<boolean> {
  const scrollView = resolveScrollView(scrollRef);
  if (!scrollView) return false;

  const [fullViewport, rect] = await Promise.all([
    measureInWindow(scrollView.getNativeScrollRef?.() ?? scrollView),
    measureInWindow(target),
  ]);
  // The part the app doesn't cover (e.g. above a bottom bar laid over the list).
  const viewport = fullViewport && applyInsets(fullViewport, insets);
  if (!fullViewport || !viewport || !rect) return false;
  // Where the uncovered part starts, from the top (or left) of the scroll view.
  const inset = horizontal ? viewport.x - fullViewport.x : viewport.y - fullViewport.y;

  const start = horizontal ? rect.x - viewport.x : rect.y - viewport.y;
  const size = horizontal ? rect.width : rect.height;
  const viewportSize = horizontal ? viewport.width : viewport.height;
  if (start >= padding && start + size <= viewportSize - padding) return false;

  // Content-relative position: measure against the content container. The New
  // Architecture requires a native ref here; a node handle is the fallback for
  // React Native versions without getInnerViewRef.
  const content = await measureLayout(target, scrollView.getInnerViewRef?.() ?? findNodeHandle(scrollView));
  if (!content) return false;

  const contentStart = horizontal ? content.x : content.y;
  const offset = Math.max(
    0,
    size > viewportSize - padding * 2
      ? contentStart - inset - padding
      : contentStart - inset - (viewportSize - size) / 2,
  );
  scrollView.scrollTo(horizontal ? { x: offset, animated } : { y: offset, animated });
  return true;
}
