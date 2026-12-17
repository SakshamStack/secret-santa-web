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
    <div className="sss-card rounded-2xl p-6 shadow-lg space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold">
            Off-Limit Pairs (Exclusions)
          </h3>
          <p className="text-xs sss-muted">
            Couples/roommates (symmetric) or last year&apos;s matches (directed).
          </p>
        </div>

        <button
          type="button"
          onClick={onCheckFeasibility}
          className="rounded-xl sss-subtle text-xs font-bold px-3 py-2 transition hover:opacity-85"
        >
          Check Feasibility
        </button>
      </div>

      {feasibility && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
            feasibility.feasible
              ? 'bg-emerald-500/15 border-emerald-400/35'
              : 'bg-rose-500/15 border-rose-400/35'
          }`}
        >
          {feasibility.feasible ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          )}
          <div>
            <p className="font-bold">
              {feasibility.feasible
                ? `Valid Solution Verified (${feasibility.participantCount} participants)`
                : 'Impossible Constraint Graph Detected'}
            </p>
            {!feasibility.feasible && feasibility.reason && (
              <p className="mt-0.5 sss-muted">{feasibility.reason}</p>
            )}
            {!feasibility.feasible &&
              feasibility.bottleneckGivers &&
              feasibility.bottleneckGivers.length > 0 && (
                <p className="mt-1 font-semibold">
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
            className="sm:col-span-4 rounded-xl sss-input px-3 py-2 text-xs"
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
            className="sm:col-span-3 rounded-xl sss-input px-2 py-2 text-xs"
          >
            <option value="SYMMETRIC">↔ Mutual exclusion</option>
            <option value="DIRECTED">→ Cannot draw</option>
          </select>

          <select
            value={receiverSub}
            onChange={(e) => setReceiverSub(e.target.value)}
            className="sm:col-span-3 rounded-xl sss-input px-3 py-2 text-xs"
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
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl sss-btn-secondary text-xs px-3 py-2 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </form>
      )}

      {displayedRules.length === 0 ? (
        <p className="text-xs sss-muted italic">No exclusion rules configured yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {displayedRules.map((rule) => (
            <li
              key={rule.key}
              className="flex items-center justify-between gap-2 rounded-xl sss-subtle px-3 py-2 text-xs"
            >
              <span className="flex items-center gap-1.5 font-semibold">
                <span>{nameBySub.get(rule.giverSub) ?? rule.giverSub}</span>
                {rule.ruleType === 'SYMMETRIC' ? (
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[#F5C451]" />
                ) : (
                  <ArrowRight className="w-3.5 h-3.5 text-[#F5C451]" />
                )}
                <span>{nameBySub.get(rule.receiverSub) ?? rule.receiverSub}</span>
                <span className="text-[10px] uppercase tracking-wider sss-muted ml-1">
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
                  className="sss-muted hover:text-rose-400 p-1"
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
