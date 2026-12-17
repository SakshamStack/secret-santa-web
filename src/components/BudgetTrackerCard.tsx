'use client';

import { useEffect, useState } from 'react';
import type { CurrencyCode } from '@shared/types';
import { api } from '@/lib/api';
import { PiggyBank, Save } from 'lucide-react';

export function BudgetTrackerCard({
  exchangeId,
  budgetAmount,
  currency,
}: {
  exchangeId: string;
  budgetAmount: number;
  currency: CurrencyCode;
}) {
  const [giftPrice, setGiftPrice] = useState('0');
  const [shippingCost, setShippingCost] = useState('0');
  const [wrappingExtras, setWrappingExtras] = useState('0');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getMyBudget(exchangeId)
      .then(({ budget }) => {
        if (!active) return;
        setGiftPrice(String(budget.giftPrice ?? 0));
        setShippingCost(String(budget.shippingCost ?? 0));
        setWrappingExtras(String(budget.wrappingExtras ?? 0));
        setNotes(budget.notes ?? '');
      })
      .catch(() => {
        // Ignore if not yet initialized
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [exchangeId]);

  const totalSpent =
    (Number(giftPrice) || 0) +
    (Number(shippingCost) || 0) +
    (Number(wrappingExtras) || 0);
  const remaining = budgetAmount - totalSpent;
  const pct = Math.min(100, Math.max(0, (totalSpent / Math.max(1, budgetAmount)) * 100));

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await api.saveMyBudget(exchangeId, {
        giftPrice: Number(giftPrice) || 0,
        shippingCost: Number(shippingCost) || 0,
        wrappingExtras: Number(wrappingExtras) || 0,
        notes,
      });
      setMsg('Saved privately to your account.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to save budget.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="sss-subtle rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <PiggyBank className="w-4 h-4 text-[#F5C451]" />
            Private Giver Budget Tracker
          </h3>
          <p className="text-xs sss-muted">
            Visible ONLY to you — hidden from organizer and recipient.
          </p>
        </div>
        <span className="text-xs font-bold">
          {totalSpent.toFixed(2)} / {budgetAmount} {currency}
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Gift budget utilization"
        className="w-full h-2.5 rounded-full bg-black/25 overflow-hidden"
      >
        <div
          style={{ width: `${pct}%` }}
          className={`h-full transition-all ${
            remaining < 0 ? 'bg-rose-500' : 'bg-[#F5C451]'
          }`}
        />
      </div>

      <p className="text-xs font-medium">
        {remaining >= 0
          ? `${remaining.toFixed(2)} ${currency} remaining within cap`
          : `${Math.abs(remaining).toFixed(2)} ${currency} over exchange cap`}
      </p>

      {!loading && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] sss-muted mb-1">Gift</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={giftPrice}
                onChange={(e) => setGiftPrice(e.target.value)}
                className="w-full rounded-xl sss-input px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] sss-muted mb-1">Shipping</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={shippingCost}
                onChange={(e) => setShippingCost(e.target.value)}
                className="w-full rounded-xl sss-input px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] sss-muted mb-1">Wrap / Extras</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={wrappingExtras}
                onChange={(e) => setWrappingExtras(e.target.value)}
                className="w-full rounded-xl sss-input px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Private gift/tracking notes (optional)"
              className="flex-1 rounded-xl sss-input px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1 rounded-xl sss-btn-secondary px-3 py-1.5 text-xs transition hover:opacity-90 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </>
      )}

      {msg && <p className="text-xs sss-muted">{msg}</p>}
    </form>
  );
}
