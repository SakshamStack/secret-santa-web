'use client';

import { useEffect, useState } from 'react';
import type { CurrencyCode, ParticipantProfile, WishlistItem } from '@shared/types';
import { Plus, Save, Trash2 } from 'lucide-react';

export function WishlistEditor({
  me,
  budgetAmount,
  currency,
  onSave,
}: {
  me: ParticipantProfile;
  budgetAmount: number;
  currency: CurrencyCode;
  onSave: (payload: {
    displayName: string;
    city: string;
    shippingAddress: string;
    allergiesNotes: string;
    wishlist: WishlistItem[];
  }) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(me.displayName);
  const [city, setCity] = useState(me.city ?? '');
  const [shippingAddress, setShippingAddress] = useState(me.shippingAddress ?? '');
  const [allergiesNotes, setAllergiesNotes] = useState(me.allergiesNotes ?? '');
  const [wishlist, setWishlist] = useState<WishlistItem[]>(me.wishlist ?? []);

  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(me.displayName);
    setCity(me.city ?? '');
    setShippingAddress(me.shippingAddress ?? '');
    setAllergiesNotes(me.allergiesNotes ?? '');
    setWishlist(me.wishlist ?? []);
  }, [me]);

  function addItem() {
    setError(null);
    const title = newTitle.trim();
    if (!title) return;
    const price = newPrice ? Number(newPrice) : undefined;
    if (price !== undefined && (Number.isNaN(price) || price > budgetAmount || price < 0)) {
      setError(`Estimated price must be between 0 and ${budgetAmount} ${currency}.`);
      return;
    }

    const item: WishlistItem = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`,
      title,
      url: newUrl.trim() || undefined,
      estimatedPrice: price,
      notes: newNotes.trim() || undefined,
    };
    setWishlist((prev) => [...prev, item]);
    setNewTitle('');
    setNewUrl('');
    setNewPrice('');
    setNewNotes('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      await onSave({
        displayName,
        city,
        shippingAddress,
        allergiesNotes,
        wishlist,
      });
      setSavedMsg('Shipping address & wishlist saved securely.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl bg-white/95 border border-frost-200 p-6 shadow-lg space-y-5"
    >
      <div>
        <h2 className="font-display text-lg font-bold text-pine-900">
          Your Shipping & Private Wishlist
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Your full shipping address and wishlist are shown ONLY to your assigned Secret Santa.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Display Name
          </label>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pine-700"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            City (Visible to group)
          </label>
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Seattle, WA"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pine-700"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          Private Shipping Address (Only your Santa sees this)
        </label>
        <textarea
          value={shippingAddress}
          onChange={(e) => setShippingAddress(e.target.value)}
          rows={2}
          placeholder="Street, Apt/Suite, City, State/Postal Code, Country"
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pine-700"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          Allergies, Sizes & Preferences
        </label>
        <input
          value={allergiesNotes}
          onChange={(e) => setAllergiesNotes(e.target.value)}
          placeholder="e.g. Nut allergy, loves pour-over coffee, shirt size M"
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pine-700"
        />
      </div>

      <div className="border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-pine-900">
            Wishlist Items (Max {budgetAmount} {currency})
          </h3>
        </div>

        {wishlist.length > 0 && (
          <ul className="space-y-2 mb-3">
            {wishlist.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-frost-50 border border-frost-200 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-800 truncate">{item.title}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {item.estimatedPrice !== undefined ? `${item.estimatedPrice} ${currency}` : 'No price'}
                    {item.notes ? ` · ${item.notes}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWishlist((prev) => prev.filter((x) => x.id !== item.id))}
                  className="text-slate-400 hover:text-cranberry-600 p-1"
                  aria-label="Remove item"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="grid sm:grid-cols-12 gap-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Gift title"
            className="sm:col-span-5 rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <input
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            type="number"
            min="0"
            max={budgetAmount}
            step="0.01"
            placeholder={`Price (≤${budgetAmount})`}
            className="sm:col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://... (optional)"
            className="sm:col-span-4 rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <input
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="Color, size, or notes (optional)"
            className="sm:col-span-9 rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={addItem}
            className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-xl bg-frost-100 hover:bg-frost-200 text-pine-900 text-xs font-semibold px-3 py-2 transition"
          >
            <Plus className="w-4 h-4" /> Add Item
          </button>
        </div>
      </div>

      {error && (
        <p className="text-xs text-cranberry-700 bg-cranberry-100/70 rounded-xl px-3 py-2">
          {error}
        </p>
      )}
      {savedMsg && (
        <p className="text-xs text-pine-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
          {savedMsg}
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-pine-800 hover:bg-pine-700 text-white text-sm font-semibold px-5 py-2.5 transition disabled:opacity-50"
      >
        <Save className="w-4 h-4" />
        {saving ? 'Saving...' : 'Save Shipping & Wishlist'}
      </button>
    </form>
  );
}
