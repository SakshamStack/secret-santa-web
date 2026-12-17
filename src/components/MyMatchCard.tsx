'use client';

import { useState } from 'react';
import confetti from 'canvas-confetti';
import { AnimatePresence, motion } from 'framer-motion';
import type { CurrencyCode, MyMatchResponse } from '@shared/types';
import {
  AlertCircle,
  ExternalLink,
  Gift,
  Lock,
  MapPin,
  Sparkles,
  Star,
} from 'lucide-react';
import { BudgetTrackerCard } from './BudgetTrackerCard';
import { GiftIdeasPanel } from './GiftIdeasPanel';
import { useTheme } from './ThemeProvider';

export function MyMatchCard({
  exchangeId,
  match,
  currency,
  budgetAmount,
}: {
  exchangeId: string;
  match: MyMatchResponse | null;
  currency: CurrencyCode;
  budgetAmount: number;
}) {
  const { reducedMotion } = useTheme();
  const [opened, setOpened] = useState(false);

  if (!match || match.exchangeStatus !== 'DRAWN') {
    return (
      <div className="sss-card rounded-2xl p-6 shadow-lg">
        <div className="flex items-center gap-3 mb-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl sss-btn-primary">
            <Lock className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-display text-lg font-bold">Your Secret Match</h2>
            <p className="text-xs sss-muted">
              Only visible to you via JWT-isolated lookup
            </p>
          </div>
        </div>
        <p className="text-sm sss-muted mt-3">
          Waiting for the organizer to run the constrained draw. Once drawn, an interactive
          gift box will appear here to reveal your assigned recipient privately.
        </p>
      </div>
    );
  }

  if (!match.assigned || !match.recipient) {
    return (
      <div className="sss-card rounded-2xl p-6 shadow-lg">
        <h2 className="font-display text-lg font-bold mb-2">Your Secret Match</h2>
        <p className="text-sm sss-muted">
          No active match is assigned to your account (for example, if marked dropped out).
        </p>
      </div>
    );
  }

  const { recipient } = match;
  const isUpdated = Boolean(match.matchUpdatedAt && (match.version ?? 1) > 1);

  function handleRevealTap() {
    setOpened(true);
    if (!reducedMotion) {
      try {
        confetti({
          particleCount: 70,
          spread: 65,
          origin: { y: 0.6 },
          colors: ['#F5C451', '#D62839', '#1B5E3F', '#FFFFFF'],
        });
      } catch {
        // Ignore confetti errors in headless test environments
      }
    }
  }

  return (
    <div className="sss-card rounded-2xl p-6 shadow-xl space-y-5">
      {isUpdated && (
        <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-4 py-3 flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 text-[#F5C451] shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <p className="font-bold">Your Secret Match Was Silently Updated</p>
            <p className="sss-muted">
              A participant dropped out and the blind solver reassigned your match (v
              {match.version}). Review your updated recipient & shipping address below.
            </p>
          </div>
        </div>
      )}

      {!opened ? (
        <div className="py-6 text-center space-y-4">
          <p className="text-xs font-bold uppercase tracking-widest text-[#F5C451]">
            Draw Complete · Sealed For Your Eyes Only
          </p>
          <h2 className="font-display text-2xl font-bold">
            Tap the Gift Box to Reveal Your Match
          </h2>

          <motion.button
            type="button"
            onClick={handleRevealTap}
            whileHover={reducedMotion ? undefined : { scale: 1.04, rotate: [-1, 1, 0] }}
            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
            aria-label="Open gift box to reveal your Secret Santa match"
            className="mx-auto relative flex flex-col items-center justify-center w-44 h-44 rounded-3xl sss-subtle border-2 border-[#F5C451]/70 shadow-xl cursor-pointer focus:outline-none focus:ring-4 focus:ring-[#F5C451]/50"
          >
            {/* Lid */}
            <motion.div
              animate={reducedMotion ? undefined : { y: [0, -4, 0] }}
              transition={reducedMotion ? undefined : { repeat: Infinity, duration: 2.4 }}
              className="w-28 h-6 rounded-t-xl sss-btn-primary border-b-2 border-black/20 flex items-center justify-center shadow"
            >
              <span className="text-[10px] font-extrabold uppercase tracking-widest">
                Unwrap
              </span>
            </motion.div>
            {/* Box Base */}
            <div className="w-24 h-20 rounded-b-xl bg-[#D62839] text-white flex items-center justify-center relative shadow-inner">
              <div className="absolute inset-y-0 w-4 bg-[#F5C451]" />
              <Gift className="w-8 h-8 relative z-10 text-white drop-shadow" />
            </div>
          </motion.button>

          <p className="text-xs sss-muted">
            Zero-knowledge guarantee: only your account can decrypt this assignment.
          </p>
        </div>
      ) : (
        <AnimatePresence>
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.35 }}
            className="space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl sss-btn-primary shadow">
                  <Gift className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#F5C451] flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    Your Assigned Recipient
                  </p>
                  <h2 className="font-display text-2xl font-bold">
                    {recipient.displayName}
                  </h2>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full sss-btn-primary text-xs px-3 py-1">
                  Budget: {budgetAmount} {currency}
                </span>
                <button
                  type="button"
                  onClick={() => setOpened(false)}
                  className="text-xs sss-subtle rounded-lg px-2.5 py-1 hover:opacity-80"
                >
                  Re-seal
                </button>
              </div>
            </div>

            <div className="rounded-xl sss-subtle p-4">
              <p className="text-xs font-bold uppercase tracking-wider sss-muted flex items-center gap-1.5 mb-1">
                <MapPin className="w-3.5 h-3.5 text-[#F5C451]" />
                Shipping Destination ({recipient.city || 'City not provided'})
              </p>
              <p className="text-sm font-medium whitespace-pre-line">
                {recipient.shippingAddress || 'Recipient has not added a street address yet.'}
              </p>
            </div>

            {recipient.allergiesNotes && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3.5">
                <p className="text-xs font-bold mb-0.5">Allergies & Preferences</p>
                <p className="text-sm">{recipient.allergiesNotes}</p>
              </div>
            )}

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider sss-muted mb-2.5">
                Private Wishlist ({recipient.wishlist.length})
              </h3>
              {recipient.wishlist.length === 0 ? (
                <p className="text-sm sss-muted italic">
                  Your recipient has not added wishlist items yet.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {recipient.wishlist.map((item) => (
                    <li
                      key={item.id}
                      className={`rounded-xl p-3.5 flex items-start justify-between gap-3 ${
                        item.isTopWish
                          ? 'sss-subtle border-[#F5C451]'
                          : 'sss-subtle'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          {item.isTopWish && (
                            <span className="inline-flex items-center gap-1 rounded-full sss-btn-primary px-2 py-0.5 text-[10px]">
                              <Star className="w-3 h-3 fill-current" />
                              Top Wish
                            </span>
                          )}
                          <p className="text-sm font-bold">{item.title}</p>
                        </div>
                        {item.notes && (
                          <p className="text-xs sss-muted mt-0.5">{item.notes}</p>
                        )}
                        {item.url && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold underline mt-1"
                          >
                            View idea link <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      {item.estimatedPrice !== undefined && (
                        <span className="shrink-0 rounded-lg sss-card px-2.5 py-1 text-xs font-bold">
                          ~{item.estimatedPrice} {currency}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <GiftIdeasPanel exchangeId={exchangeId} currency={currency} />

            <BudgetTrackerCard
              exchangeId={exchangeId}
              budgetAmount={budgetAmount}
              currency={currency}
            />
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
}
