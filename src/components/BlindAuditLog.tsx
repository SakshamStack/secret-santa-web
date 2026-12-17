'use client';

import type { AuditEntry } from '@shared/types';
import { ShieldCheck } from 'lucide-react';

export function BlindAuditLog({ entries }: { entries: AuditEntry[] }) {
  return (
    <div className="sss-card rounded-2xl p-5 shadow-xl">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#F5C451]" />
          <h3 className="font-display text-base font-bold">Blind Audit Log</h3>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-widest sss-btn-primary px-2.5 py-0.5 rounded-full">
          DynamoDB Verified
        </span>
      </div>
      <p className="text-xs sss-muted mb-4">
        Privacy-preserving event stream. Zero match pairs are ever logged or exposed.
      </p>

      {entries.length === 0 ? (
        <p className="text-xs sss-muted italic">No events recorded yet.</p>
      ) : (
        <ul className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
          {entries.map((entry) => (
            <li key={entry.auditId} className="rounded-xl sss-subtle px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#F5C451]">
                <span>{entry.eventType}</span>
                <span className="sss-muted font-normal">
                  {new Date(entry.createdAt).toLocaleString()}
                </span>
              </div>
              <p className="mt-1 leading-relaxed">{entry.summary}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
