import React, { forwardRef, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { ScrollView } from 'react-native';
import type { ScrollViewProps } from 'react-native';
import type { ScrollableHandle } from '../core/TourEngine';
import type { VisibleInsets } from '../types';
import { TourEngineContext, TourScopeContext, TourScrollableContext } from './context';

export interface TourScrollableProps {
  /** Ref to the scroll container: a ScrollView, FlatList or SectionList. */
  scrollRef: React.RefObject<any>;
  /** Set for a horizontal list. */
  horizontal?: boolean;
  /**
   * Name for steps with `scrollToIndex: { list: name, index }`: the list is scrolled to
   * an item that isn't rendered yet. Only needed for that.
   */
  name?: string;
  /**
   * Parts of the container's edges the app covers (pt), e.g. `{ bottom: 64 }` for a fixed
   * bar laid over the end of the list. Highlights stop at it and targets are scrolled
   * into the uncovered part.
   */
  visibleInsets?: VisibleInsets;
  children?: React.ReactNode;
}

/**
 * Lets tours scroll targets inside a scroll container into view. Wrap the list
 * (its items are descendants, so they find it). Scroll containers inside each other
 * (a horizontal row in a vertical page) are scrolled innermost first when each is
 * wrapped:
 *
 * ```tsx
 * const listRef = useRef<FlatList>(null);
 * <TourScrollable scrollRef={listRef}>
 *   <FlatList ref={listRef} … />
 * </TourScrollable>
 * ```
 */
export const TourScrollable: React.FC<TourScrollableProps> = ({
  scrollRef,
  horizontal = false,
  name,
  visibleInsets,
  children,
}) => {
  const engine = useContext(TourEngineContext);
  const parent = useContext(TourScrollableContext);
  const scope = useContext(TourScopeContext);
  const { top, bottom, left, right } = visibleInsets ?? {};
  const handle = useMemo<ScrollableHandle>(
    () => ({
      ref: scrollRef,
      horizontal,
      parent,
      scope,
      insets: top || bottom || left || right ? { top, bottom, left, right } : undefined,
    }),
    [scrollRef, horizontal, parent, scope, top, bottom, left, right],
  );

  useEffect(() => {
    if (!engine || !name) return;
    return engine.registerList(name, handle);
  }, [engine, name, handle]);

  return <TourScrollableContext.Provider value={handle}>{children}</TourScrollableContext.Provider>;
};

/** What FlatList / SectionList pass to `onScrollToIndexFailed`. */
export interface ScrollToIndexFailedInfo {
  index: number;
  highestMeasuredFrameIndex: number;
  averageItemLength: number;
}

/** Retries per item before giving up (each retry lands closer, as more items get measured). */
const SCROLL_TO_INDEX_MAX_RETRIES = 5;
const SCROLL_TO_INDEX_RETRY_MS = 50;

/**
 * `onScrollToIndexFailed` for a FlatList / SectionList without `getItemLayout`, so
 * `scrollToIndex` steps (and your own `scrollToIndex` calls) reach items that haven't
 * been rendered yet: jumps near the item using the average item size, then tries again.
 *
 * ```tsx
 * <FlatList ref={listRef} onScrollToIndexFailed={scrollToIndexFailedHandler(listRef)} … />
 * ```
 */
export function scrollToIndexFailedHandler(
  listRef: React.RefObject<any>,
): (info: ScrollToIndexFailedInfo) => void {
  let retries = 0;
  let lastIndex = -1;
  return info => {
    retries = info.index === lastIndex ? retries + 1 : 0;
    lastIndex = info.index;
    if (retries >= SCROLL_TO_INDEX_MAX_RETRIES) return;
    listRef.current?.scrollToOffset?.({ offset: info.averageItemLength * info.index, animated: false });
    setTimeout(
      () => listRef.current?.scrollToIndex?.({ index: info.index, animated: true, viewPosition: 0.5 }),
      SCROLL_TO_INDEX_RETRY_MS,
    );
  };
}

export interface TourScrollViewProps extends ScrollViewProps {
  /** See `TourScrollable`'s `visibleInsets`. */
  visibleInsets?: VisibleInsets;
}

/** A ScrollView that tours can scroll. A `ref` is forwarded to the inner ScrollView. */
export const TourScrollView = forwardRef<ScrollView, TourScrollViewProps>(
  ({ visibleInsets, ...props }, forwardedRef) => {
    const scrollRef = useRef<ScrollView | null>(null);

    const setRef = useCallback(
      (node: ScrollView | null) => {
        scrollRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef],
    );

    return (
      <TourScrollable scrollRef={scrollRef} horizontal={!!props.horizontal} visibleInsets={visibleInsets}>
        <ScrollView {...props} ref={setRef} />
      </TourScrollable>
    );
  },
);

TourScrollView.displayName = 'TourScrollView';
