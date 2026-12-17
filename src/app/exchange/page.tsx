'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { FeasibilityResult, MyMatchResponse } from '@shared/types';
import { AuthShell } from '@/components/AuthShell';
import { BlindAuditLog } from '@/components/BlindAuditLog';
import { ExclusionsPanel } from '@/components/ExclusionsPanel';
import { MyMatchCard } from '@/components/MyMatchCard';
import { WishlistEditor } from '@/components/WishlistEditor';
import { api, type ExchangeOverviewResponse } from '@/lib/api';
import {
  ArrowLeft,
  Check,
  Copy,
  DatabaseZap,
  MapPin,
  Shuffle,
  UserMinus,
  Users,
} from 'lucide-react';

function ExchangeWorkspaceInner() {
  const searchParams = useSearchParams();
  const exchangeId = searchParams.get('id') ?? '';

  const [overview, setOverview] = useState<ExchangeOverviewResponse | null>(null);
  const [myMatch, setMyMatch] = useState<MyMatchResponse | null>(null);
  const [feasibility, setFeasibility] = useState<FeasibilityResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAll = useCallback(async () => {
    if (!exchangeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const ov = await api.getExchange(exchangeId);
      setOverview(ov);
      if (ov.exchange.status === 'DRAWN') {
        const match = await api.getMyMatch(exchangeId);
        setMyMatch(match);
      } else {
        setMyMatch(null);
      }
      if (ov.isOrganizer && ov.exchange.status === 'OPEN') {
        const feas = await api.checkFeasibility(exchangeId);
        setFeasibility(feas.feasibility);
      }
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load exchange.',
      });
    } finally {
      setLoading(false);
    }
  }, [exchangeId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function copyInviteLink() {
    if (!overview) return;
    const url = `${window.location.origin}/join?code=${encodeURIComponent(
      overview.exchange.joinCode
    )}`;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleDemoSeed() {
    if (!exchangeId) return;
    setActionBusy(true);
    setBanner(null);
    try {
      const res = await api.seedDemo(exchangeId);
      setBanner({
        type: 'ok',
        text: `Seeded ${res.seededParticipants} cross-city participants and ${res.seededExclusions} exclusion constraints into DynamoDB.`,
      });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Demo seeding failed.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRunDraw() {
    if (!exchangeId) return;
    setActionBusy(true);
    setBanner(null);
    try {
      const res = await api.runDraw(exchangeId);
      setBanner({
        type: 'ok',
        text: `Draw Verified & Committed for ${res.participantCount} participants! Zero assignments exposed to organizer.`,
      });
      await loadAll();
    } catch (err) {
      const typed = err as Error & { diagnostic?: FeasibilityResult };
      if (typed.diagnostic) setFeasibility(typed.diagnostic);
      setBanner({ type: 'err', text: typed.message });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDropout(targetSub: string, displayName: string) {
    if (!exchangeId) return;
    if (
      !window.confirm(
        `Mark ${displayName} as Dropped Out? Our blind solver will silently reassign the minimum affected Santa(s) without exposing any pairs.`
      )
    ) {
      return;
    }
    setActionBusy(true);
    setBanner(null);
    try {
      const res = await api.markDropout(exchangeId, targetSub);
      setBanner({ type: 'ok', text: res.summary });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Dropout reassignment failed.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  if (!exchangeId) {
    return (
      <div className="rounded-2xl bg-white p-8 text-center">
        <p className="text-sm text-slate-600 mb-3">Missing exchange ID.</p>
        <Link href="/" className="text-sm font-semibold text-cranberry-600 hover:underline">
          Return to Dashboard
        </Link>
      </div>
    );
  }

  if (loading && !overview) {
    return (
      <div className="rounded-2xl bg-white/10 border border-white/15 p-8 text-white text-center">
        Loading exchange workspace...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="rounded-2xl bg-white p-8 text-center">
        <p className="text-sm text-cranberry-700 mb-3">
          {banner?.text ?? 'Exchange not found or access denied.'}
        </p>
        <Link href="/" className="text-sm font-semibold text-pine-800 hover:underline">
          Back to Exchanges
        </Link>
      </div>
    );
  }

  const { exchange, isOrganizer, me, participants, exclusions, auditLog } = overview;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-100 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" /> All Exchanges
        </Link>
      </div>

      {/* Exchange Header */}
      <div className="rounded-3xl bg-white/10 border border-white/15 p-6 text-white backdrop-blur-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className={`rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                  exchange.status === 'DRAWN'
                    ? 'bg-emerald-400/20 text-emerald-200 border border-emerald-300/30'
                    : 'bg-gold-400/20 text-gold-400 border border-gold-400/30'
                }`}
              >
                {exchange.status === 'DRAWN' ? 'Draw Committed' : 'Open for Signups'}
              </span>
              {isOrganizer && (
                <span className="rounded-full bg-cranberry-600/80 px-3 py-0.5 text-[11px] font-semibold">
                  Organizer
                </span>
              )}
            </div>
            <h1 className="font-display text-3xl font-bold">{exchange.name}</h1>
            <p className="text-xs sm:text-sm text-emerald-100/80 mt-1">
              Budget: {exchange.budgetAmount} {exchange.currency} · Ship by {exchange.deadline}
              {exchange.themeNotes ? ` · "${exchange.themeNotes}"` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl bg-black/25 border border-white/15 px-3.5 py-2 text-xs">
              <span className="text-emerald-200/70 mr-2">Invite Code:</span>
              <span className="font-mono font-bold tracking-widest text-gold-400">
                {exchange.joinCode}
              </span>
            </div>
            <button
              type="button"
              onClick={copyInviteLink}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3.5 py-2 text-xs font-semibold transition"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied Link!' : 'Copy Invite Link'}
            </button>
          </div>
        </div>

        {/* Organizer Live Controls */}
        {isOrganizer && (
          <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center gap-3">
            {exchange.status === 'OPEN' && (
              <>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleDemoSeed}
                  className="inline-flex items-center gap-2 rounded-xl bg-gold-500 hover:bg-gold-400 text-pine-950 text-xs font-bold px-4 py-2.5 transition disabled:opacity-50"
                >
                  <DatabaseZap className="w-4 h-4" />
                  Quick Demo Seeder (DynamoDB)
                </button>
                <button
                  type="button"
                  disabled={actionBusy || participants.filter((p) => p.status === 'ACTIVE').length < 2}
                  onClick={handleRunDraw}
                  className="inline-flex items-center gap-2 rounded-xl bg-cranberry-600 hover:bg-cranberry-500 text-white text-xs font-bold px-5 py-2.5 shadow-lg transition disabled:opacity-50"
                >
                  <Shuffle className="w-4 h-4" />
                  Run Constrained Secret Draw
                </button>
              </>
            )}
            <span className="text-xs text-emerald-100/70">
              Zero-Knowledge Mode: Organizer never sees who drew whom.
            </span>
          </div>
        )}
      </div>

      {banner && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm font-medium border ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-pine-900'
              : 'bg-cranberry-100 border-cranberry-500/40 text-cranberry-700'
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: My Match + My Profile/Wishlist */}
        <div className="lg:col-span-7 space-y-6">
          <MyMatchCard
            match={myMatch}
            currency={exchange.currency}
            budgetAmount={exchange.budgetAmount}
          />

          {me && (
            <WishlistEditor
              me={me}
              budgetAmount={exchange.budgetAmount}
              currency={exchange.currency}
              onSave={async (payload) => {
                await api.updateMyProfile(exchangeId, payload);
                await loadAll();
              }}
            />
          )}

          {isOrganizer && (
            <ExclusionsPanel
              participants={participants}
              exclusions={exclusions}
              exchangeStatus={exchange.status}
              feasibility={feasibility}
              onAddExclusion={async (giverSub, receiverSub, ruleType) => {
                await api.addExclusion(exchangeId, { giverSub, receiverSub, ruleType });
                await loadAll();
              }}
              onRemoveExclusion={async (giverSub, receiverSub, symmetric) => {
                await api.removeExclusion(exchangeId, { giverSub, receiverSub, symmetric });
                await loadAll();
              }}
              onCheckFeasibility={async () => {
                const res = await api.checkFeasibility(exchangeId);
                setFeasibility(res.feasibility);
              }}
            />
          )}
        </div>

        {/* Right Column: Participants Roster + Blind Audit Log */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-2xl bg-white/95 border border-frost-200 p-6 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-pine-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-pine-700" />
                Participants ({participants.length})
              </h3>
            </div>

            <ul className="space-y-2.5">
              {participants.map((p) => (
                <li
                  key={p.userSub}
                  className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                    p.status === 'DROPPED_OUT'
                      ? 'bg-slate-100 border-slate-200 opacity-65'
                      : 'bg-frost-50 border-frost-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {p.displayName}
                      </span>
                      {p.isOrganizer && (
                        <span className="text-[10px] font-bold uppercase bg-pine-900 text-white px-2 py-0.5 rounded-full">
                          Org
                        </span>
                      )}
                      {p.status === 'DROPPED_OUT' && (
                        <span className="text-[10px] font-bold uppercase bg-cranberry-100 text-cranberry-700 px-2 py-0.5 rounded-full">
                          Dropped Out
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-500 mt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" />
                        {p.city || 'City TBD'}
                      </span>
                      <span>{p.wishlistCount} wishlist item(s)</span>
                      <span>{p.hasAddress ? 'Address ready' : 'Needs address'}</span>
                    </div>
                  </div>

                  {isOrganizer &&
                    exchange.status === 'DRAWN' &&
                    p.status === 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleDropout(p.userSub, p.displayName)}
                        title="Handle late dropout silently"
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-cranberry-100 hover:bg-cranberry-600 hover:text-white text-cranberry-700 text-[11px] font-semibold px-2.5 py-1.5 transition disabled:opacity-40"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        Drop Out
                      </button>
                    )}
                </li>
              ))}
            </ul>
          </div>

          <BlindAuditLog entries={auditLog} />
        </div>
      </div>
    </div>
  );
}

export default function ExchangePage() {
  return (
    <AuthShell>
      <Suspense
        fallback={
          <div className="rounded-2xl bg-white/10 p-8 text-white text-center">
            Loading exchange...
          </div>
        }
      >
        <ExchangeWorkspaceInner />
      </Suspense>
    </AuthShell>
  );
}
