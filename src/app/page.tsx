'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CurrencyCode, Exchange } from '@shared/types';
import { AuthShell } from '@/components/AuthShell';
import { api } from '@/lib/api';
import { Calendar, Coins, KeyRound, PlusCircle, Sparkles, Users } from 'lucide-react';

const CURRENCIES: CurrencyCode[] = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY'];

export default function HomePage() {
  const router = useRouter();
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Exchange Form
  const [name, setName] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('50');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [deadline, setDeadline] = useState('2026-12-23');
  const [themeNotes, setThemeNotes] = useState('');
  const [city, setCity] = useState('');
  const [creating, setCreating] = useState(false);

  // Join by Code
  const [joinCode, setJoinCode] = useState('');
  const [joinCity, setJoinCity] = useState('');
  const [joining, setJoining] = useState(false);

  async function loadExchanges() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listExchanges();
      setExchanges(data.exchanges);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load exchanges.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadExchanges();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const { exchange } = await api.createExchange({
        name,
        budgetAmount: Number(budgetAmount),
        currency,
        deadline,
        themeNotes: themeNotes.trim() || undefined,
        city: city.trim() || undefined,
      });
      router.push(`/exchange?id=${encodeURIComponent(exchange.exchangeId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create exchange.');
      setCreating(false);
    }
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    setError(null);
    try {
      const { exchange } = await api.joinExchange({
        joinCode: joinCode.trim(),
        city: joinCity.trim() || undefined,
      });
      router.push(`/exchange?id=${encodeURIComponent(exchange.exchangeId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join exchange.');
      setJoining(false);
    }
  }

  return (
    <AuthShell>
      <div className="space-y-8">
        <div className="rounded-3xl bg-white/10 border border-white/15 p-6 sm:p-8 text-white backdrop-blur-md">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-gold-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Cross-City Holiday Exchanges
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold mt-1">
                Your Gift Exchanges
              </h1>
              <p className="text-sm text-emerald-100/80 mt-2 max-w-2xl">
                Create an exchange, invite friends across cities, set couple or last-year
                exclusions, and let our zero-knowledge solver handle draws and late dropouts
                privately.
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl bg-cranberry-100 border border-cranberry-500/40 px-4 py-3 text-sm text-cranberry-700">
            {error}
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Left: Create & Join */}
          <div className="lg:col-span-5 space-y-6">
            <form
              onSubmit={handleCreate}
              className="rounded-2xl bg-white/95 border border-frost-200 p-6 shadow-xl space-y-4"
            >
              <div className="flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-cranberry-600" />
                <h2 className="font-display text-xl font-bold text-pine-900">
                  Start a New Exchange
                </h2>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Exchange Name
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="e.g. College Crew Winter 2026"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Gift Budget
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={budgetAmount}
                    onChange={(e) => setBudgetAmount(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Shipping Deadline
                  </label>
                  <input
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    required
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
                    placeholder="e.g. Boston, MA"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Theme Notes (Optional)
                </label>
                <input
                  value={themeNotes}
                  onChange={(e) => setThemeNotes(e.target.value)}
                  placeholder="e.g. Cozy winter treats or local city favorites"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-xl bg-cranberry-600 hover:bg-cranberry-700 text-white text-sm font-semibold py-2.5 transition disabled:opacity-50"
              >
                {creating ? 'Creating Exchange...' : 'Create Secret Santa Exchange'}
              </button>
            </form>

            <form
              onSubmit={handleJoin}
              className="rounded-2xl bg-white/95 border border-frost-200 p-6 shadow-xl space-y-3"
            >
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-pine-700" />
                <h2 className="font-display text-lg font-bold text-pine-900">
                  Join with Invite Code
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="6-char code"
                  required
                  maxLength={10}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase tracking-widest font-mono"
                />
                <input
                  value={joinCity}
                  onChange={(e) => setJoinCity(e.target.value)}
                  placeholder="Your city"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={joining}
                className="w-full rounded-xl bg-pine-800 hover:bg-pine-700 text-white text-sm font-semibold py-2.5 transition disabled:opacity-50"
              >
                {joining ? 'Joining...' : 'Join Exchange'}
              </button>
            </form>
          </div>

          {/* Right: Active Exchanges */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl bg-white/95 border border-frost-200 p-6 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-xl font-bold text-pine-900 flex items-center gap-2">
                  <Users className="w-5 h-5 text-pine-700" />
                  Active Exchanges
                </h2>
                <button
                  type="button"
                  onClick={loadExchanges}
                  className="text-xs font-semibold text-pine-700 hover:underline"
                >
                  Refresh
                </button>
              </div>

              {loading ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  Loading your exchanges...
                </p>
              ) : exchanges.length === 0 ? (
                <div className="rounded-2xl bg-frost-50 border border-dashed border-slate-300 p-8 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    You haven&apos;t joined an exchange yet.
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Create one on the left (and try the Quick Demo Seeder!) or enter a friend&apos;s
                    invite code.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {exchanges.map((ex) => (
                    <li key={ex.exchangeId}>
                      <Link
                        href={`/exchange?id=${encodeURIComponent(ex.exchangeId)}`}
                        className="block rounded-2xl border border-frost-200 hover:border-pine-600 bg-frost-50/70 hover:bg-white p-4 transition shadow-sm hover:shadow"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="font-display text-lg font-bold text-pine-900">
                              {ex.name}
                            </h3>
                            {ex.themeNotes && (
                              <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">
                                {ex.themeNotes}
                              </p>
                            )}
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${
                              ex.status === 'DRAWN'
                                ? 'bg-emerald-100 text-pine-800'
                                : 'bg-gold-100 text-amber-800'
                            }`}
                          >
                            {ex.status === 'DRAWN' ? 'Draw Complete' : 'Open'}
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1">
                            <Coins className="w-3.5 h-3.5 text-gold-500" />
                            {ex.budgetAmount} {ex.currency}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-cranberry-600" />
                            Ship by {ex.deadline}
                          </span>
                          <span className="font-mono bg-white border border-slate-200 rounded px-2 py-0.5 text-[11px]">
                            Code: {ex.joinCode}
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </AuthShell>
  );
}
