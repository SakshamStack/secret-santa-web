'use client';

import { useState } from 'react';
import type { CurrencyCode, GiftIdea } from '@shared/types';
import { api } from '@/lib/api';
import { Sparkles } from 'lucide-react';

export function GiftIdeasPanel({
  exchangeId,
  currency,
}: {
  exchangeId: string;
  currency: CurrencyCode;
}) {
  const [ideas, setIdeas] = useState<GiftIdea[]>([]);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [resetAtUtc, setResetAtUtc] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.getGiftIdeas(exchangeId);
      setIdeas(res.ideas);
      setRemaining(res.remainingToday);
      setResetAtUtc(res.resetAtUtc);
      if (res.notice) setNotice(res.notice);
    } catch (err) {
      const typed = err as Error & { statusCode?: number; resetAtUtc?: string };
      if (typed.statusCode === 429) {
        setRemaining(0);
        if (typed.resetAtUtc) setResetAtUtc(typed.resetAtUtc);
      }
      setError(typed.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="sss-subtle rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#F5C451]" />
            AI Gift Ideas Helper (Amazon Bedrock)
          </h3>
          <p className="text-xs sss-muted">
            Anonymous wishlist & budget sent to Nova Micro — zero PII leaves AWS.
            {remaining !== null && ` (${remaining}/3 left today)`}
          </p>
        </div>

        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading || remaining === 0}
          className="rounded-xl sss-btn-primary px-3.5 py-2 text-xs transition hover:opacity-90 disabled:opacity-50"
        >
          {loading ? 'Brainstorming...' : 'Gift Ideas'}
        </button>
      </div>

      {notice && (
        <p className="text-xs rounded-xl bg-amber-500/15 border border-amber-400/30 px-3 py-2">
          {notice}
        </p>
      )}

      {error && (
        <p className="text-xs rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2">
          {error}
          {resetAtUtc ? ` Resets at ${new Date(resetAtUtc).toLocaleString()}.` : ''}
        </p>
      )}

      {ideas.length > 0 && (
        <ul className="space-y-2">
          {ideas.map((idea, idx) => (
            <li key={idx} className="sss-card rounded-xl p-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <span className="font-bold text-sm">{idea.title}</span>
                <span className="shrink-0 rounded-lg sss-subtle px-2 py-0.5 font-semibold">
                  {idea.estimatedPrice.includes(currency)
                    ? idea.estimatedPrice
                    : `${idea.estimatedPrice}`}
                </span>
              </div>
              <p className="sss-muted mt-1">{idea.rationale}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
