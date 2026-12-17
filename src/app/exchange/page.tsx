'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { FeasibilityResult, MyMatchResponse } from '@shared/types';
import { AuthShell } from '@/components/AuthShell';
import { BlindAuditLog } from '@/components/BlindAuditLog';
import { BlindDrawOrbitModal } from '@/components/BlindDrawOrbitModal';
import { CountdownTimer } from '@/components/CountdownTimer';
import { ExclusionsPanel } from '@/components/ExclusionsPanel';
import { MyMatchCard } from '@/components/MyMatchCard';
import { WishlistEditor } from '@/components/WishlistEditor';
import { WorldMapSvg } from '@/components/WorldMapSvg';
import { api, type ExchangeOverviewResponse } from '@/lib/api';
import {
  ArrowLeft,
  Bell,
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
  const [drawAnimating, setDrawAnimating] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [reminderDays, setReminderDays] = useState('5');

  const loadAll = useCallback(async () => {
    if (!exchangeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const ov = await api.getExchange(exchangeId);
      setOverview(ov);
      setReminderDays(String(ov.exchange.shippingReminderDaysBefore ?? 5));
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
    setDrawAnimating(true);
    setBanner(null);
    try {
      const [res] = await Promise.all([
        api.runDraw(exchangeId),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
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
      setDrawAnimating(false);
      setActionBusy(false);
    }
  }

  async function handleUpdateSchedule() {
    if (!exchangeId) return;
    setActionBusy(true);
    setBanner(null);
    try {
      const res = await api.updateSchedules(exchangeId, Number(reminderDays) || 5);
      setBanner({
        type: 'ok',
        text: `Reminder schedules updated (${res.shippingReminderDaysBefore} days before deadline).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update schedule.',
      });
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
      <div className="sss-card rounded-2xl p-8 text-center">
        <p className="text-sm sss-muted mb-3">Missing exchange ID.</p>
        <Link href="/" className="text-sm font-bold underline">
          Return to Dashboard
        </Link>
      </div>
    );
  }

  if (loading && !overview) {
    return (
      <div className="sss-card rounded-2xl p-8 text-center">
        Loading exchange workspace...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="sss-card rounded-2xl p-8 text-center">
        <p className="text-sm mb-3">
          {banner?.text ?? 'Exchange not found or access denied.'}
        </p>
        <Link href="/" className="text-sm font-bold underline">
          Back to Exchanges
        </Link>
      </div>
    );
  }

  const { exchange, isOrganizer, me, participants, exclusions, auditLog } = overview;

  return (
    <div className="space-y-6">
      <BlindDrawOrbitModal open={drawAnimating} participants={participants} />

      <div className="flex items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-bold hover:underline"
        >
          <ArrowLeft className="w-4 h-4" /> All Exchanges
        </Link>
      </div>

      {/* Exchange Header */}
      <div className="sss-card rounded-3xl p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className={`rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                  exchange.status === 'DRAWN'
                    ? 'bg-emerald-500/20 border border-emerald-400/40'
                    : 'sss-btn-primary'
                }`}
              >
                {exchange.status === 'DRAWN' ? 'Draw Committed' : 'Open for Signups'}
              </span>
              {isOrganizer && (
                <span className="rounded-full sss-btn-secondary px-3 py-0.5 text-[11px]">
                  Organizer
                </span>
              )}
            </div>
            <h1 className="font-display text-3xl font-bold">{exchange.name}</h1>
            <p className="text-xs sm:text-sm sss-muted mt-1">
              Budget: {exchange.budgetAmount} {exchange.currency} · Ship by {exchange.deadline}
              {exchange.themeNotes ? ` · "${exchange.themeNotes}"` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl sss-subtle px-3.5 py-2 text-xs">
              <span className="sss-muted mr-2">Invite Code:</span>
              <span className="font-mono font-bold tracking-widest text-[#F5C451]">
                {exchange.joinCode}
              </span>
            </div>
            <button
              type="button"
              onClick={copyInviteLink}
              className="inline-flex items-center gap-1.5 rounded-xl sss-subtle px-3.5 py-2 text-xs font-bold transition hover:opacity-85"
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
                  className="inline-flex items-center gap-2 rounded-xl sss-btn-primary text-xs px-4 py-2.5 transition hover:opacity-90 disabled:opacity-50"
                >
                  <DatabaseZap className="w-4 h-4" />
                  Quick Demo Seeder (DynamoDB)
                </button>
                <button
                  type="button"
                  disabled={
                    actionBusy ||
                    participants.filter((p) => p.status === 'ACTIVE').length < 2
                  }
                  onClick={handleRunDraw}
                  className="inline-flex items-center gap-2 rounded-xl sss-btn-secondary text-xs px-5 py-2.5 shadow-lg transition hover:opacity-90 disabled:opacity-50"
                >
                  <Shuffle className="w-4 h-4" />
                  Run Constrained Secret Draw
                </button>
              </>
            )}

            <div className="flex items-center gap-2 text-xs sss-subtle rounded-xl px-3 py-1.5">
              <Bell className="w-3.5 h-3.5 text-[#F5C451]" />
              <span>Ship reminder</span>
              <input
                type="number"
                min="1"
                max="30"
                value={reminderDays}
                onChange={(e) => setReminderDays(e.target.value)}
                aria-label="Days before deadline for shipping reminder"
                className="w-12 rounded-lg sss-input px-2 py-0.5 text-xs text-center"
              />
              <span>days before</span>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleUpdateSchedule}
                className="font-bold underline hover:opacity-80"
              >
                Save Schedule
              </button>
            </div>
          </div>
        )}
      </div>

      {banner && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm font-medium border ${
            banner.type === 'ok'
              ? 'bg-emerald-500/15 border-emerald-400/40'
              : 'bg-rose-500/15 border-rose-400/40'
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left Column */}
        <div className="lg:col-span-7 space-y-6">
          <MyMatchCard
            exchangeId={exchangeId}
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

        {/* Right Column */}
        <div className="lg:col-span-5 space-y-6">
          <CountdownTimer deadline={exchange.deadline} />

          <WorldMapSvg participants={participants} />

          <div className="sss-card rounded-2xl p-6 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold flex items-center gap-2">
                <Users className="w-5 h-5 text-[#F5C451]" />
                Participants ({participants.length})
              </h3>
            </div>

            <ul className="space-y-2.5">
              {participants.map((p) => (
                <li
                  key={p.userSub}
                  className={`rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 sss-subtle ${
                    p.status === 'DROPPED_OUT' ? 'opacity-60' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold truncate">
                        {p.displayName}
                      </span>
                      {p.isOrganizer && (
                        <span className="text-[10px] font-bold uppercase sss-btn-primary px-2 py-0.5 rounded-full">
                          Org
                        </span>
                      )}
                      {p.status === 'DROPPED_OUT' && (
                        <span className="text-[10px] font-bold uppercase bg-rose-500/20 border border-rose-400/40 px-2 py-0.5 rounded-full">
                          Dropped Out
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs sss-muted mt-0.5">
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
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-rose-500/20 hover:bg-rose-600 hover:text-white border border-rose-400/40 text-[11px] font-bold px-2.5 py-1.5 transition disabled:opacity-40"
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
          <div className="sss-card rounded-2xl p-8 text-center">
            Loading exchange...
          </div>
        }
      >
        <ExchangeWorkspaceInner />
      </Suspense>
    </AuthShell>
  );
}
