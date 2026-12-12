import React, { useEffect, useRef, useState } from 'react';

export interface ToastItem {
  id: number;
  text: string;
  kind: 'info' | 'broadcast';
}

interface ToastQueueProps {
  items: ToastItem[];
  onDismiss: (id: number) => void;
}

export const ToastQueue: React.FC<ToastQueueProps> = ({ items, onDismiss }) => {
  const current = items[0] ?? null;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [marqueeOffset, setMarqueeOffset] = useState(0);
  const [marqueeDuration, setMarqueeDuration] = useState(0);

  useEffect(() => {
    if (!current) return;
    const container = containerRef.current;
    const textEl = textRef.current;

    let extraMs = 0;
    if (container && textEl) {
      const overflow = textEl.scrollWidth - container.clientWidth;
      if (overflow > 8) {
        const durationSec = Math.max(2.5, overflow / 70);
        setMarqueeOffset(-overflow - 16);
        setMarqueeDuration(durationSec);
        extraMs = durationSec * 1000;
      } else {
        setMarqueeOffset(0);
        setMarqueeDuration(0);
      }
    }

    const holdMs = current.kind === 'broadcast' ? 4000 : 2700;
    const timer = setTimeout(() => {
      onDismiss(current.id);
    }, holdMs + extraMs);

    return () => clearTimeout(timer);
  }, [current, onDismiss]);

  if (!current) return null;

  const isBroadcast = current.kind === 'broadcast';
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-14 max-sm:portrait:top-12 max-sm:portrait:bottom-auto z-40 flex justify-center px-3">
      <button
        type="button"
        onClick={() => onDismiss(current.id)}
        className={`pointer-events-auto max-w-xl w-full sm:w-auto sm:min-w-[300px] overflow-hidden rounded-full border-2 px-5 py-2 text-sm sm:text-base font-bold shadow-xl transition-transform active:scale-95 cursor-pointer ${
          isBroadcast
            ? 'bg-gradient-to-b from-red-500 to-rose-700 border-rose-200 text-white'
            : 'bg-gradient-to-b from-indigo-500 to-blue-700 border-sky-200 text-white'
        }`}
        title="Click to dismiss"
      >
        <div ref={containerRef} className="overflow-hidden whitespace-nowrap">
          <span
            ref={textRef}
            className={marqueeOffset < 0 ? 'inline-block cube4-marquee-text' : 'inline-block'}
            style={
              marqueeOffset < 0
                ? ({
                    '--marquee-offset': `${marqueeOffset}px`,
                    '--marquee-duration': `${marqueeDuration}s`,
                  } as React.CSSProperties)
                : undefined
            }
          >
            {current.text}
          </span>
        </div>
      </button>
    </div>
  );
};
