'use client';

import type { CurrencyCode, MyMatchResponse } from '@shared/types';
import { AlertCircle, ExternalLink, Gift, Lock, MapPin, Sparkles } from 'lucide-react';

export function MyMatchCard({
  match,
  currency,
  budgetAmount,
}: {
  match: MyMatchResponse | null;
  currency: CurrencyCode;
  budgetAmount: number;
}) {
  if (!match || match.exchangeStatus !== 'DRAWN') {
    return (
      <div className="rounded-2xl bg-white/95 border border-frost-200 p-6 shadow-lg">
        <div className="flex items-center gap-3 mb-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-pine-900 text-gold-400">
            <Lock className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-display text-lg font-bold text-pine-900">
              Your Secret Match
            </h2>
            <p className="text-xs text-slate-500">
              Only visible to you via JWT-isolated lookup
            </p>
          </div>
        </div>
        <p className="text-sm text-slate-600 mt-3">
          Waiting for the organizer to run the constrained draw. Once drawn, your assigned
          recipient, their shipping address, and wishlist will appear here—never visible to
          anyone else.
        </p>
      </div>
    );
  }

  if (!match.assigned || !match.recipient) {
    return (
      <div className="rounded-2xl bg-white/95 border border-frost-200 p-6 shadow-lg">
        <h2 className="font-display text-lg font-bold text-pine-900 mb-2">
          Your Secret Match
        </h2>
        <p className="text-sm text-slate-600">
          No active match is assigned to your account (for example, if marked dropped out).
        </p>
      </div>
    );
  }

  const { recipient } = match;
  const isUpdated = Boolean(match.matchUpdatedAt && (match.version ?? 1) > 1);

  return (
    <div className="rounded-2xl bg-gradient-to-br from-white via-white to-gold-100/50 border border-gold-400/50 p-6 shadow-xl">
      {isUpdated && (
        <div className="mb-4 rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 flex items-start gap-2.5 text-amber-900">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <p className="font-semibold">Your Secret Match Was Silently Updated</p>
            <p>
              A participant dropped out and the blind solver reassigned your match (v
              {match.version}). Please review your updated recipient & shipping address below.
            </p>
          </div>
        </div>
      )}

      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-cranberry-600 text-white shadow">
            <Gift className="w-5 h-5" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cranberry-600 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              Your Assigned Recipient
            </p>
            <h2 className="font-display text-2xl font-bold text-pine-900">
              {recipient.displayName}
            </h2>
          </div>
        </div>
        <span className="rounded-full bg-pine-900 text-white text-xs font-medium px-3 py-1">
          Budget: {budgetAmount} {currency}
        </span>
      </div>

      <div className="mt-5 rounded-xl bg-frost-50 border border-frost-200 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-1">
          <MapPin className="w-3.5 h-3.5 text-cranberry-600" />
          Shipping Destination ({recipient.city || 'City not provided'})
        </p>
        <p className="text-sm font-medium text-slate-800 whitespace-pre-line">
          {recipient.shippingAddress || 'Recipient has not added a street address yet.'}
        </p>
      </div>

      {recipient.allergiesNotes && (
        <div className="mt-4 rounded-xl bg-cranberry-100/50 border border-cranberry-500/20 p-3.5">
          <p className="text-xs font-semibold text-cranberry-700 mb-0.5">
            Allergies & Preferences
          </p>
          <p className="text-sm text-slate-800">{recipient.allergiesNotes}</p>
        </div>
      )}

      <div className="mt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
          Private Wishlist ({recipient.wishlist.length})
        </h3>
        {recipient.wishlist.length === 0 ? (
          <p className="text-sm text-slate-500 italic">
            Your recipient has not added wishlist items yet.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {recipient.wishlist.map((item) => (
              <li
                key={item.id}
                className="rounded-xl bg-white border border-frost-200 p-3.5 flex items-start justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                  {item.notes && (
                    <p className="text-xs text-slate-600 mt-0.5">{item.notes}</p>
                  )}
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-pine-700 hover:underline mt-1"
                    >
                      View idea link <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                {item.estimatedPrice !== undefined && (
                  <span className="shrink-0 rounded-lg bg-emerald-50 text-pine-800 border border-emerald-200 px-2.5 py-1 text-xs font-semibold">
                    ~{item.estimatedPrice} {currency}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
