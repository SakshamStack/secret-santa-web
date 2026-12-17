'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthShell } from '@/components/AuthShell';
import { api } from '@/lib/api';
import { Gift } from 'lucide-react';

function JoinExchangeInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialCode = (searchParams.get('code') ?? '').toUpperCase();

  const [joinCode, setJoinCode] = useState(initialCode);
  const [displayName, setDisplayName] = useState('');
  const [city, setCity] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { exchange } = await api.joinExchange({
        joinCode: joinCode.trim(),
        displayName: displayName.trim() || undefined,
        city: city.trim() || undefined,
        shippingAddress: shippingAddress.trim() || undefined,
      });
      router.push(`/exchange?id=${encodeURIComponent(exchange.exchangeId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join exchange.');
      setBusy(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto rounded-3xl bg-white/95 border border-frost-200 p-8 shadow-2xl">
      <div className="flex items-center gap-3 mb-4">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-cranberry-600 text-white">
          <Gift className="w-5 h-5" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-bold text-pine-900">
            Join Secret Santa Exchange
          </h1>
          <p className="text-xs text-slate-500">
            Your shipping address stays strictly private to your Secret Santa.
          </p>
        </div>
      </div>

      <form onSubmit={handleJoin} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Invite Code
          </label>
          <input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            required
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono uppercase tracking-widest"
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Your Name
            </label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="How friends know you"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Your City
            </label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Denver, CO"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Private Shipping Address (Optional now, editable later)
          </label>
          <textarea
            value={shippingAddress}
            onChange={(e) => setShippingAddress(e.target.value)}
            rows={2}
            placeholder="Street, Apt, City, Postal Code"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
        </div>

        {error && (
          <p className="text-xs text-cranberry-700 bg-cranberry-100/70 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-cranberry-600 hover:bg-cranberry-700 text-white text-sm font-semibold py-2.5 transition disabled:opacity-50"
        >
          {busy ? 'Joining...' : 'Join Gift Exchange'}
        </button>
      </form>
    </div>
  );
}

export default function JoinPage() {
  return (
    <AuthShell>
      <Suspense fallback={<div className="text-white text-center">Loading invite...</div>}>
        <JoinExchangeInner />
      </Suspense>
    </AuthShell>
  );
}
