'use client';

import type { AuditEntry } from '@shared/types';
import { ShieldCheck } from 'lucide-react';

export function BlindAuditLog({ entries }: { entries: AuditEntry[] }) {
  return (
    <div className="rounded-2xl bg-pine-950/90 border border-white/15 p-5 text-white shadow-xl">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-gold-400" />
          <h3 className="font-display text-base font-bold">Blind Audit Log</h3>
        </div>
        <span className="text-[10px] uppercase tracking-widest text-emerald-300/80 bg-white/10 px-2.5 py-0.5 rounded-full">
          DynamoDB Verified
        </span>
      </div>
      <p className="text-xs text-emerald-100/70 mb-4">
        Privacy-preserving event stream. Zero match pairs are ever logged or exposed.
      </p>

      {entries.length === 0 ? (
        <p className="text-xs text-emerald-200/60 italic">No events recorded yet.</p>
      ) : (
        <ul className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
          {entries.map((entry) => (
            <li
              key={entry.auditId}
              className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-gold-400 font-semibold">
                <span>{entry.eventType}</span>
                <span className="text-emerald-200/60 font-normal">
                  {new Date(entry.createdAt).toLocaleString()}
                </span>
              </div>
              <p className="text-emerald-50/90 mt-1 leading-relaxed">{entry.summary}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
