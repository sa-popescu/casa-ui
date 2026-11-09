// The row of room chips in the header on a wide screen: it fades out at the
// edge that has more rooms beyond it, and a mouse can drag it sideways. A drag
// that moved swallows the click it ends with, so it never also opens a room.
import React from 'react';

const ROOM_TITLE_DRAG_THRESHOLD_PX = 8;

type PointerDragState = {
  pointerId: number;
  startX: number;
  scrollLeft: number;
  didMove: boolean;
};

export function useRoomTitleScroller({
  activeRoomTitleKey,
  roomTabCount,
}: {
  activeRoomTitleKey: string;
  roomTabCount: number;
}) {
  const roomTitleScrollerRef = React.useRef<HTMLDivElement | null>(null);
  const roomTitleDragRef = React.useRef<PointerDragState | null>(null);
  const roomTitleSuppressClickRef = React.useRef(false);
  const [roomTitleScrollEdges, setRoomTitleScrollEdges] = React.useState({
    start: false,
    end: false,
  });

  const updateRoomTitleScrollEdges = React.useCallback(() => {
    const scroller = roomTitleScrollerRef.current;
    if (!scroller) {
      return;
    }
    const maxScrollLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const nextEdges = {
      start: scroller.scrollLeft > 2,
      end: scroller.scrollLeft < maxScrollLeft - 2,
    };
    setRoomTitleScrollEdges((current) => {
      if (current.start === nextEdges.start && current.end === nextEdges.end) {
        return current;
      }
      return nextEdges;
    });
  }, []);

  React.useLayoutEffect(() => {
    updateRoomTitleScrollEdges();
    const scroller = roomTitleScrollerRef.current;
    if (!scroller) {
      return;
    }

    const handleResize = () => updateRoomTitleScrollEdges();
    window.addEventListener('resize', handleResize);
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(handleResize)
        : null;
    observer?.observe(scroller);
    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [activeRoomTitleKey, roomTabCount, updateRoomTitleScrollEdges]);

  const roomTitleMaskStyle = React.useMemo<React.CSSProperties>(() => {
    let maskImage = 'none';
    if (roomTitleScrollEdges.start && roomTitleScrollEdges.end) {
      maskImage =
        'linear-gradient(90deg, transparent 0, #000 1.25rem, #000 calc(100% - 1.25rem), transparent 100%)';
    } else if (roomTitleScrollEdges.start) {
      maskImage = 'linear-gradient(90deg, transparent 0, #000 1.25rem, #000 100%)';
    } else if (roomTitleScrollEdges.end) {
      maskImage = 'linear-gradient(90deg, #000 0, #000 calc(100% - 1.25rem), transparent 100%)';
    }
    return {
      maskImage,
      WebkitMaskImage: maskImage,
    };
  }, [roomTitleScrollEdges.end, roomTitleScrollEdges.start]);

  const handleRoomTitlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = roomTitleScrollerRef.current;
    const target = event.target as Element | null;
    if (
      !scroller ||
      event.pointerType !== 'mouse' ||
      target?.closest('button, a, input, textarea, select, [role="button"]') ||
      (event.pointerType === 'mouse' && event.button !== 0) ||
      scroller.scrollWidth <= scroller.clientWidth + 1
    ) {
      return;
    }
    roomTitleDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      scrollLeft: scroller.scrollLeft,
      didMove: false,
    };
    roomTitleSuppressClickRef.current = false;
    if (!scroller.hasPointerCapture(event.pointerId)) {
      scroller.setPointerCapture(event.pointerId);
    }
  };

  const handleRoomTitlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = roomTitleScrollerRef.current;
    const dragState = roomTitleDragRef.current;
    if (!scroller || !dragState || dragState.pointerId !== event.pointerId) {
      return;
    }
    const dragOffset = event.clientX - dragState.startX;
    if (!dragState.didMove && Math.abs(dragOffset) < ROOM_TITLE_DRAG_THRESHOLD_PX) {
      return;
    }
    dragState.didMove = true;
    event.preventDefault();
    scroller.scrollLeft = dragState.scrollLeft - dragOffset;
    updateRoomTitleScrollEdges();
  };

  const handleRoomTitlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = roomTitleScrollerRef.current;
    const dragState = roomTitleDragRef.current;
    if (!scroller || !dragState || dragState.pointerId !== event.pointerId) {
      return;
    }
    roomTitleDragRef.current = null;
    roomTitleSuppressClickRef.current = dragState.didMove;
    if (scroller.hasPointerCapture(event.pointerId)) {
      scroller.releasePointerCapture(event.pointerId);
    }
    if (dragState.didMove) {
      window.setTimeout(() => {
        roomTitleSuppressClickRef.current = false;
      }, 0);
    }
  };

  const handleRoomTitleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!roomTitleSuppressClickRef.current) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    roomTitleSuppressClickRef.current = false;
  };

  return {
    scrollerRef: roomTitleScrollerRef,
    maskStyle: roomTitleMaskStyle,
    onPointerDown: handleRoomTitlePointerDown,
    onPointerMove: handleRoomTitlePointerMove,
    onPointerEnd: handleRoomTitlePointerEnd,
    onClickCapture: handleRoomTitleClickCapture,
    onScroll: updateRoomTitleScrollEdges,
  };
}

export type RoomTitleScroller = ReturnType<typeof useRoomTitleScroller>;
