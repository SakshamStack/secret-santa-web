'use client';

const FLAKES = [
  { left: '6%', size: 4, duration: '14s', delay: '0s' },
  { left: '14%', size: 6, duration: '18s', delay: '3s' },
  { left: '23%', size: 3, duration: '13s', delay: '5s' },
  { left: '34%', size: 5, duration: '19s', delay: '1s' },
  { left: '46%', size: 4, duration: '16s', delay: '7s' },
  { left: '58%', size: 6, duration: '21s', delay: '2s' },
  { left: '67%', size: 3, duration: '15s', delay: '6s' },
  { left: '76%', size: 5, duration: '17s', delay: '4s' },
  { left: '85%', size: 4, duration: '14s', delay: '8s' },
  { left: '93%', size: 6, duration: '20s', delay: '1.5s' },
];

export function Snowfall() {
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
