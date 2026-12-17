'use client';

import { motion } from 'framer-motion';
import type { ParticipantPublic } from '@shared/types';
import { Lock, ShieldCheck } from 'lucide-react';
import { useTheme } from './ThemeProvider';

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

/**
 * Privacy-preserving draw animation: participant avatars orbit around a sealed
 * vault emblem and settle cleanly—never displaying arrows, lines, or pairing hints.
 */
export function BlindDrawOrbitModal({
  open,
  participants,
}: {
  open: boolean;
  participants: ParticipantPublic[];
}) {
  const { reducedMotion } = useTheme();
  if (!open) return null;

  const active = participants.filter((p) => p.status === 'ACTIVE').slice(0, 12);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Running blind constrained draw"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="sss-card max-w-md w-full rounded-3xl p-8 text-center shadow-2xl">
        <div className="inline-flex items-center gap-1.5 rounded-full sss-subtle px-3 py-1 text-xs font-semibold mb-4">
          <ShieldCheck className="w-4 h-4 text-[#F5C451]" />
          <span>Zero-Knowledge Hopcroft-Karp Draw</span>
        </div>

        <h2 className="font-display text-2xl font-bold mb-2">
          Sealing Secret Matches...
        </h2>
        <p className="text-xs sss-muted mb-6">
          Validating all exclusion constraints inside AWS Lambda without exposing pairings.
        </p>

        <div className="relative mx-auto w-56 h-56 flex items-center justify-center">
          <motion.div
            animate={reducedMotion ? undefined : { rotate: 360 }}
            transition={
              reducedMotion
                ? undefined
                : { repeat: Infinity, duration: 6, ease: 'linear' }
            }
            className="absolute inset-0"
          >
            {active.map((p, idx) => {
              const angle = (idx / Math.max(1, active.length)) * Math.PI * 2;
              const radius = 84;
              const x = Math.cos(angle) * radius;
              const y = Math.sin(angle) * radius;
              return (
                <div
                  key={p.userSub}
                  style={{
                    transform: `translate(${x}px, ${y}px)`,
                  }}
                  className="absolute left-1/2 top-1/2 -ml-5 -mt-5 w-10 h-10 rounded-full sss-btn-primary flex items-center justify-center text-xs font-bold shadow-md"
                  title={p.displayName}
                >
                  {initialsOf(p.displayName)}
                </div>
              );
            })}
          </motion.div>

          <div className="w-16 h-16 rounded-2xl sss-subtle flex items-center justify-center shadow-inner">
            <Lock className="w-7 h-7 text-[#F5C451]" />
          </div>
        </div>
      </div>
    </div>
  );
}
