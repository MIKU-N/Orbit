import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  applyCardPointerClient,
  applyCardPointerLocal,
  clearCardPointer,
  type MotionCardHandle,
} from '../motion';

export type { MotionCardHandle } from '../motion';

interface MotionCardProps extends React.HTMLAttributes<HTMLDivElement> {
  enableTilt: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}

export const MotionCard = forwardRef<MotionCardHandle, MotionCardProps>(function MotionCard(
  {
    enableTilt,
    disabled = false,
    className = '',
    children,
    onMouseEnter,
    onMouseMove,
    onMouseLeave,
    ...rest
  },
  ref,
) {
  const cardRef = useRef<HTMLDivElement>(null);
  const spotlightActive = enableTilt && !disabled;

  useImperativeHandle(
    ref,
    () => ({
      updatePointerLocal: (localX: number, localY: number) => {
        if (cardRef.current) {
          applyCardPointerLocal(cardRef.current, localX, localY, spotlightActive);
        }
      },
      updatePointerFromClient: (clientX: number, clientY: number) => {
        if (cardRef.current) {
          applyCardPointerClient(cardRef.current, clientX, clientY, spotlightActive);
        }
      },
      clearPointer: () => {
        if (cardRef.current) {
          clearCardPointer(cardRef.current);
        }
      },
      getElement: () => cardRef.current,
    }),
    [spotlightActive],
  );

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    if (!spotlightActive) {
      clearCardPointer(card);
    }
  }, [spotlightActive]);

  const handleEnter = (e: React.MouseEvent<HTMLDivElement>) => {
    applyCardPointerClient(e.currentTarget, e.clientX, e.clientY, spotlightActive);
    onMouseEnter?.(e);
  };

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    applyCardPointerClient(e.currentTarget, e.clientX, e.clientY, spotlightActive);
    onMouseMove?.(e);
  };

  const handleLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    const card = e.currentTarget;
    // Keep hover state intact when cursor transitions from card padding into a nested iframe
    if (!card.matches(':hover')) {
      clearCardPointer(card);
    }
    onMouseLeave?.(e);
  };

  return (
    <div
      ref={cardRef}
      data-spotlight={spotlightActive ? 'on' : 'off'}
      data-tilt={spotlightActive ? 'on' : 'off'}
      data-disabled={disabled ? 'true' : undefined}
      className={`glass motion-card ${className}`}
      onMouseEnter={handleEnter}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      {...rest}
    >
      {children}
    </div>
  );
});
