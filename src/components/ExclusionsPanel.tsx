'use client';

import { useState } from 'react';
import type {
  ExchangeStatus,
  ExclusionRule,
  FeasibilityResult,
  ParticipantPublic,
} from '@shared/types';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Plus,
  Trash2,
} from 'lucide-react';

export function ExclusionsPanel({
  participants,
  exclusions,
  exchangeStatus,
  feasibility,
  onAddExclusion,
  onRemoveExclusion,
  onCheckFeasibility,
}: {
  participants: ParticipantPublic[];
  exclusions: ExclusionRule[];
  exchangeStatus: ExchangeStatus;
  feasibility: FeasibilityResult | null;
  onAddExclusion: (
    giverSub: string,
    receiverSub: string,
    ruleType: 'SYMMETRIC' | 'DIRECTED'
  ) => Promise<void>;
  onRemoveExclusion: (
    giverSub: string,
    receiverSub: string,
    symmetric: boolean
  ) => Promise<void>;
  onCheckFeasibility: () => Promise<void>;
}) {
  const active = participants.filter((p) => p.status === 'ACTIVE');
  const [giverSub, setGiverSub] = useState(active[0]?.userSub ?? '');
  const [receiverSub, setReceiverSub] = useState(active[1]?.userSub ?? '');
  const [ruleType, setRuleType] = useState<'SYMMETRIC' | 'DIRECTED'>('SYMMETRIC');
  const [busy, setBusy] = useState(false);

  const nameBySub = new Map(participants.map((p) => [p.userSub, p.displayName]));

  // Collapse symmetric pairs into one display row
  const displayedRules: Array<{
    key: string;
    giverSub: string;
    receiverSub: string;
    ruleType: 'SYMMETRIC' | 'DIRECTED';
  }> = [];
  const seenGroups = new Set<string>();
  for (const r of exclusions) {
    if (r.ruleType === 'SYMMETRIC' && r.pairGroupId) {
      if (seenGroups.has(r.pairGroupId)) continue;
      seenGroups.add(r.pairGroupId);
    }
    displayedRules.push({
      key: `${r.giverSub}-${r.receiverSub}-${r.ruleId}`,
      giverSub: r.giverSub,
      receiverSub: r.receiverSub,
      ruleType: r.ruleType,
    });
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!giverSub || !receiverSub || giverSub === receiverSub) return;
    setBusy(true);
    try {
      await onAddExclusion(giverSub, receiverSub, ruleType);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white/95 border border-frost-200 p-6 shadow-lg space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold text-pine-900">
            Off-Limit Pairs (Exclusions)
          </h3>
          <p className="text-xs text-slate-500">
            Couples/roommates (symmetric) or last year&apos;s matches (directed).
          </p>
        </div>

        <button
          type="button"
          onClick={onCheckFeasibility}
          className="rounded-xl bg-frost-100 hover:bg-frost-200 text-pine-900 text-xs font-semibold px-3 py-2 transition"
        >
          Check Feasibility
        </button>
      </div>

      {feasibility && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
            feasibility.feasible
              ? 'bg-emerald-50 border-emerald-200 text-pine-900'
              : 'bg-cranberry-100/70 border-cranberry-500/30 text-cranberry-700'
          }`}
        >
          {feasibility.feasible ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-cranberry-600 shrink-0 mt-0.5" />
          )}
          <div>
            <p className="font-semibold">
              {feasibility.feasible
                ? `Valid Solution Verified (${feasibility.participantCount} participants)`
                : 'Impossible Constraint Graph Detected'}
            </p>
            {!feasibility.feasible && feasibility.reason && (
              <p className="mt-0.5">{feasibility.reason}</p>
            )}
            {!feasibility.feasible &&
              feasibility.bottleneckGivers &&
              feasibility.bottleneckGivers.length > 0 && (
                <p className="mt-1 font-medium">
                  Bottleneck:{' '}
                  {feasibility.bottleneckGivers
                    .map((s) => nameBySub.get(s) ?? s)
                    .join(', ')}
                </p>
              )}
          </div>
        </div>
      )}

      {exchangeStatus === 'OPEN' && active.length >= 2 && (
        <form onSubmit={handleAdd} className="grid sm:grid-cols-12 gap-2 items-center">
          <select
            value={giverSub}
            onChange={(e) => setGiverSub(e.target.value)}
            className="sm:col-span-4 rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
          >
            {active.map((p) => (
              <option key={p.userSub} value={p.userSub}>
                {p.displayName}
              </option>
            ))}
          </select>

          <select
            value={ruleType}
            onChange={(e) => setRuleType(e.target.value as 'SYMMETRIC' | 'DIRECTED')}
            className="sm:col-span-3 rounded-xl border border-slate-200 px-2 py-2 text-xs bg-white"
          >
            <option value="SYMMETRIC">↔ Cannot draw each other</option>
            <option value="DIRECTED">→ Cannot draw</option>
          </select>

          <select
            value={receiverSub}
            onChange={(e) => setReceiverSub(e.target.value)}
            className="sm:col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
          >
            {active.map((p) => (
              <option key={p.userSub} value={p.userSub}>
                {p.displayName}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={busy || giverSub === receiverSub}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-pine-800 hover:bg-pine-700 text-white text-xs font-semibold px-3 py-2 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </form>
      )}

      {displayedRules.length === 0 ? (
        <p className="text-xs text-slate-500 italic">No exclusion rules configured yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {displayedRules.map((rule) => (
            <li
              key={rule.key}
              className="flex items-center justify-between gap-2 rounded-xl bg-frost-50 border border-frost-200 px-3 py-2 text-xs"
            >
              <span className="flex items-center gap-1.5 font-medium text-slate-800">
                <span>{nameBySub.get(rule.giverSub) ?? rule.giverSub}</span>
                {rule.ruleType === 'SYMMETRIC' ? (
                  <ArrowLeftRight className="w-3.5 h-3.5 text-cranberry-600" />
                ) : (
                  <ArrowRight className="w-3.5 h-3.5 text-amber-600" />
                )}
                <span>{nameBySub.get(rule.receiverSub) ?? rule.receiverSub}</span>
                <span className="text-[10px] uppercase tracking-wider text-slate-400 ml-1">
                  ({rule.ruleType})
                </span>
              </span>

              {exchangeStatus === 'OPEN' && (
                <button
                  type="button"
                  onClick={() =>
                    onRemoveExclusion(
                      rule.giverSub,
                      rule.receiverSub,
                      rule.ruleType === 'SYMMETRIC'
                    )
                  }
                  className="text-slate-400 hover:text-cranberry-600 p-1"
                  aria-label="Delete exclusion"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
