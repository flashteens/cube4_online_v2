import React, { useEffect, useState } from 'react';
import { WILD_FRAME_FILENAMES } from '@cube4/shared';

export const AnimatedWildCard: React.FC<{ className?: string; alt: string }> = ({
  className = '',
  alt,
}) => {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setFrame((prev) => (prev + 1) % WILD_FRAME_FILENAMES.length);
    }, 850);
    return () => clearInterval(id);
  }, []);

  return (
    <div className={`relative overflow-hidden rounded-2xl shadow-xl ${className}`}>
      {WILD_FRAME_FILENAMES.map((file, idx) => (
        <img
          key={file}
          src={`./assets/cards/${file}`}
          alt={alt}
          className={`w-full h-auto transition-opacity duration-700 ${
            idx === 0 ? 'relative' : 'absolute inset-0'
          } ${idx === frame ? 'opacity-100' : 'opacity-0'}`}
        />
      ))}
    </div>
  );
};
