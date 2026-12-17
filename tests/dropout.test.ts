import { describe, expect, it } from 'vitest';
import { resolveBlindDropout } from '@shared/engine/dropout';
import { createSeededRng } from '@shared/engine/prng';
import { pairKey, type DirectedExclusion } from '@shared/engine/solver';
import type { AssignmentEdge } from '@shared/types';

function applyPatch(
  current: readonly AssignmentEdge[],
  removedSub: string,
  updates: readonly AssignmentEdge[]
): AssignmentEdge[] {
  const map = new Map<string, string>();
  for (const edge of current) {
    if (edge.giverSub !== removedSub) {
      map.set(edge.giverSub, edge.receiverSub);
    }
  }
  for (const u of updates) {
    map.set(u.giverSub, u.receiverSub);
  }
  return Array.from(map.entries()).map(([giverSub, receiverSub]) => ({
    giverSub,
    receiverSub,
  }));
}

function assertValidAfterDropout(
  remaining: readonly string[],
  exclusions: readonly DirectedExclusion[],
  finalAssignments: readonly AssignmentEdge[]
): void {
  expect(finalAssignments).toHaveLength(remaining.length);
  const givers = new Set<string>();
  const receivers = new Set<string>();
  const forbidden = new Set(exclusions.map((e) => pairKey(e.giverSub, e.receiverSub)));

  for (const edge of finalAssignments) {
    expect(edge.giverSub).not.toBe(edge.receiverSub);
    expect(forbidden.has(pairKey(edge.giverSub, edge.receiverSub))).toBe(false);
    givers.add(edge.giverSub);
    receivers.add(edge.receiverSub);
  }

  expect(givers.size).toBe(remaining.length);
  expect(receivers.size).toBe(remaining.length);
  for (const p of remaining) {
    expect(givers.has(p)).toBe(true);
    expect(receivers.has(p)).toBe(true);
  }
}

describe('3-Tier Blind Late-Dropout Engine', () => {
  it('Tier 1 (Surgical Splice): reassigns only A -> C when A -> B -> C and (A, C) is valid', () => {
    const people = ['a', 'b', 'c', 'd', 'e'];
    const current: AssignmentEdge[] = [
      { giverSub: 'a', receiverSub: 'b' },
      { giverSub: 'b', receiverSub: 'c' },
      { giverSub: 'c', receiverSub: 'd' },
      { giverSub: 'd', receiverSub: 'e' },
      { giverSub: 'e', receiverSub: 'a' },
    ];

    const res = resolveBlindDropout(people, current, [], 'b', createSeededRng(10));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.tier).toBe(1);
      expect(res.affectedGiverSubs).toEqual(['a']);
      expect(res.updatedAssignments).toEqual([{ giverSub: 'a', receiverSub: 'c' }]);
      expect(res.auditSummary).toContain('Tier 1');

      const finalEdges = applyPatch(current, 'b', res.updatedAssignments);
      assertValidAfterDropout(['a', 'c', 'd', 'e'], [], finalEdges);
    }
  });

  it('Tier 2 (Minimal 2-Swap): resolves 2-cycle A <-> B without touching unrelated Santas', () => {
    // A <-> B is a 2-cycle; C <-> D is another cycle.
    // Dropping B gives A -> B -> A (splice A -> A is invalid!).
    // Tier 2 finds (C -> D) or (D -> C) and swaps A -> D, C -> A (only 2 affected).
    const people = ['a', 'b', 'c', 'd'];
    const current: AssignmentEdge[] = [
      { giverSub: 'a', receiverSub: 'b' },
      { giverSub: 'b', receiverSub: 'a' },
      { giverSub: 'c', receiverSub: 'd' },
      { giverSub: 'd', receiverSub: 'c' },
    ];

    const res = resolveBlindDropout(people, current, [], 'b', createSeededRng(5));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.tier).toBe(2);
      expect(res.affectedGiverSubs).toHaveLength(2);
      expect(res.affectedGiverSubs).toContain('a');
      expect(res.auditSummary).toContain('Tier 2');

      const finalEdges = applyPatch(current, 'b', res.updatedAssignments);
      assertValidAfterDropout(['a', 'c', 'd'], [], finalEdges);
    }
  });

  it('Tier 2 (Minimal 2-Swap): triggers when A -> C hits a directed or symmetric exclusion', () => {
    const people = ['a', 'b', 'c', 'd', 'e'];
    const current: AssignmentEdge[] = [
      { giverSub: 'a', receiverSub: 'b' },
      { giverSub: 'b', receiverSub: 'c' },
      { giverSub: 'c', receiverSub: 'd' },
      { giverSub: 'd', receiverSub: 'e' },
      { giverSub: 'e', receiverSub: 'a' },
    ];
    // Forbid A -> C so Tier 1 surgical splice fails
    const exclusions: DirectedExclusion[] = [{ giverSub: 'a', receiverSub: 'c' }];

    const res = resolveBlindDropout(people, current, exclusions, 'b', createSeededRng(2));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.tier).toBe(2);
      expect(res.affectedGiverSubs).toHaveLength(2);
      const finalEdges = applyPatch(current, 'b', res.updatedAssignments);
      assertValidAfterDropout(['a', 'c', 'd', 'e'], exclusions, finalEdges);
    }
  });

  it('Tier 3 (Minimum-Perturbation Re-Solve): resolves when no 2-swap exists and minimizes disturbed Santas', () => {
    // Construct a 5-node graph where B drops out in A -> B -> C:
    // Remaining: A, C, D, E.
    // Current: A->B, B->C, C->D, D->E, E->A.
    // Forbid A->C (blocks Tier 1).
    // For Tier 2, remaining edges are (C->D), (D->E), (E->A):
    //   - X=C, Y=D requires (A->D) & (C->C invalid!)
    //   - X=D, Y=E requires (A->E) & (D->C): block (A->E) OR (D->C)!
    //   - X=E, Y=A requires (A->A invalid!)
    // Wait: if we block (A->C) and (A->E), then A can ONLY give to D, and C->D already uses D!
    // What if C->D, D->E, E->A:
    //   - X=D, Y=E blocked by (A->E).
    //   - Yet a 3-way rotation DOES exist: A->D, D->C, C->E, E->A (Wait: C->E, D->C, A->D, E->A -> 3 changes: A, C, D; E->A preserved!).
    const people = ['a', 'b', 'c', 'd', 'e'];
    const current: AssignmentEdge[] = [
      { giverSub: 'a', receiverSub: 'b' },
      { giverSub: 'b', receiverSub: 'c' },
      { giverSub: 'c', receiverSub: 'd' },
      { giverSub: 'd', receiverSub: 'e' },
      { giverSub: 'e', receiverSub: 'a' },
    ];
    const exclusions: DirectedExclusion[] = [
      { giverSub: 'a', receiverSub: 'c' }, // Blocks Tier 1
      { giverSub: 'a', receiverSub: 'e' }, // Blocks Tier 2 with (D->E)
    ];

    const res = resolveBlindDropout(people, current, exclusions, 'b', createSeededRng(99));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.tier).toBe(3);
      // Optimal minimum perturbation preserves E->A (only 3 Santas change: A, C, D)
      expect(res.affectedGiverSubs).toHaveLength(3);
      expect(res.affectedGiverSubs).not.toContain('e');
      expect(res.auditSummary).toContain('Tier 3');

      const finalEdges = applyPatch(current, 'b', res.updatedAssignments);
      assertValidAfterDropout(['a', 'c', 'd', 'e'], exclusions, finalEdges);
    }
  });

  it('returns an impossible diagnostic cleanly if remaining participants cannot form a valid draw', () => {
    // 3 participants: a->b->c->a, b drops out -> only a and c remain, and a->c is excluded!
    const people = ['a', 'b', 'c'];
    const current: AssignmentEdge[] = [
      { giverSub: 'a', receiverSub: 'b' },
      { giverSub: 'b', receiverSub: 'c' },
      { giverSub: 'c', receiverSub: 'a' },
    ];
    const exclusions: DirectedExclusion[] = [{ giverSub: 'a', receiverSub: 'c' }];

    const res = resolveBlindDropout(people, current, exclusions, 'b', createSeededRng(1));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostic.feasible).toBe(false);
    }
  });
});
