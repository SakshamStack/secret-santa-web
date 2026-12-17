'use client';

import { useTheme } from './ThemeProvider';

const FLAKES = [
  { left: '5%', size: 4, duration: '14s', delay: '0s' },
  { left: '12%', size: 6, duration: '19s', delay: '2.5s' },
  { left: '21%', size: 3, duration: '13s', delay: '5s' },
  { left: '31%', size: 5, duration: '18s', delay: '1s' },
  { left: '42%', size: 4, duration: '16s', delay: '7s' },
  { left: '53%', size: 6, duration: '21s', delay: '2s' },
  { left: '63%', size: 3, duration: '15s', delay: '6s' },
  { left: '72%', size: 5, duration: '17s', delay: '4s' },
  { left: '83%', size: 4, duration: '14s', delay: '8s' },
  { left: '92%', size: 6, duration: '20s', delay: '1.5s' },
];

export function Snowfall() {
  const { reducedMotion } = useTheme();
  if (reducedMotion) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
      {FLAKES.map((f, idx) => (
        <span
          key={idx}
          className="snowflake"
          style={{
            left: f.left,
            width: `${f.size}px`,
            height: `${f.size}px`,
            animationDuration: f.duration,
            animationDelay: f.delay,
          }}
        />
      ))}
    </div>
  );
}
