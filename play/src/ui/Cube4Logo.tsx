import React from 'react';

export const Cube4Logo: React.FC<{ className?: string; compact?: boolean }> = ({
  className = '',
  compact = false,
}) => {
  return (
    <div className={`inline-flex flex-col items-center select-none ${className}`}>
      <svg
        viewBox="0 0 180 156"
        className={compact ? 'w-20 h-18' : 'w-36 h-32 md:w-44 md:h-38'}
        aria-label="Cube4 Online Logo"
      >
        <defs>
          <linearGradient id="cube4Wire" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#60A5FA" />
            <stop offset="50%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#38BDF8" />
          </linearGradient>
          <linearGradient id="cube4Four" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#93C5FD" />
            <stop offset="100%" stopColor="#6366F1" />
          </linearGradient>
          <filter id="cube4Glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Isometric Cube Back Edges */}
        <g
          fill="none"
          stroke="url(#cube4Wire)"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.45"
        >
          <polyline points="90,14 90,74 34,106" />
          <line x1="90" y1="74" x2="146" y2="106" />
        </g>

        {/* Bold Stylized '4' inside the Cube */}
        <path
          d="M110 28 L54 96 L124 96 M106 28 L106 130"
          fill="none"
          stroke="url(#cube4Four)"
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#cube4Glow)"
        />

        {/* Isometric Cube Front Edges */}
        <g
          fill="none"
          stroke="url(#cube4Wire)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#cube4Glow)"
        >
          <polygon points="90,14 146,46 146,110 90,142 34,110 34,46" />
          <polyline points="34,46 90,78 146,46" />
          <line x1="90" y1="78" x2="90" y2="142" />
        </g>
      </svg>
      {!compact && (
        <div className="-mt-2 text-center">
          <div className="text-2xl md:text-3xl font-black tracking-[0.22em] bg-gradient-to-r from-cyan-300 via-indigo-200 to-purple-300 bg-clip-text text-transparent drop-shadow">
            CUBE4
          </div>
          <div className="text-xs md:text-sm font-bold tracking-[0.38em] text-emerald-300/90 -mt-0.5">
            O.N.L.I.N.E
          </div>
        </div>
      )}
    </div>
  );
};
