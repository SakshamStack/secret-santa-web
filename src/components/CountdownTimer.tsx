'use client';

import { useEffect, useMemo, useState } from 'react';
import { Clock, Globe2 } from 'lucide-react';

interface TimeLeft {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
}

function computeTimeLeft(targetMs: number): TimeLeft {
  const diff = targetMs - Date.now();
  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  return { days, hours, minutes, seconds, expired: false };
}

export function CountdownTimer({ deadline }: { deadline: string }) {
  const targetDate = useMemo(() => new Date(`${deadline}T18:00:00Z`), [deadline]);
  const [timeLeft, setTimeLeft] = useState<TimeLeft>(() =>
    computeTimeLeft(targetDate.getTime())
  );
  const [localInfo, setLocalInfo] = useState<{ tz: string; formatted: string }>({
    tz: 'UTC',
    formatted: deadline,
  });

  useEffect(() => {
    const resolvedTz =
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local Time';
    const formatted = Number.isNaN(targetDate.getTime())
      ? deadline
      : new Intl.DateTimeFormat(undefined, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(targetDate);

    setLocalInfo({ tz: resolvedTz, formatted });
    setTimeLeft(computeTimeLeft(targetDate.getTime()));

    const id = window.setInterval(() => {
      setTimeLeft(computeTimeLeft(targetDate.getTime()));
    }, 1000);
    return () => window.clearInterval(id);
  }, [deadline, targetDate]);

  const boxes = [
    { label: 'Days', value: timeLeft.days },
    { label: 'Hours', value: timeLeft.hours },
    { label: 'Mins', value: timeLeft.minutes },
    { label: 'Secs', value: timeLeft.seconds },
  ];

  return (
    <div className="sss-card rounded-2xl p-5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#F5C451]" />
          <h3 className="font-display text-base font-bold">
            Exchange Countdown
          </h3>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] sss-subtle rounded-full px-2.5 py-1">
          <Globe2 className="w-3.5 h-3.5 text-[#F5C451]" />
          <span>{localInfo.tz}</span>
        </span>
      </div>

      {timeLeft.expired ? (
        <div className="sss-subtle rounded-xl p-3 text-sm font-semibold text-center">
          Exchange deadline reached ({localInfo.formatted})
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-2 text-center">
          {boxes.map((b) => (
            <div key={b.label} className="sss-subtle rounded-xl py-2.5 px-1">
              <div className="font-display text-2xl font-bold tabular-nums">
                {String(b.value).padStart(2, '0')}
              </div>
              <div className="text-[10px] uppercase tracking-wider sss-muted">
                {b.label}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs sss-muted mt-3">
        Target in your timezone: <strong className="font-semibold">{localInfo.formatted}</strong>
      </p>
    </div>
  );
}
