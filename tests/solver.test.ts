import { describe, expect, it } from 'vitest';
import { createSeededRng } from '@shared/engine/prng';
import {
  checkConstraintFeasibility,
  pairKey,
  solveConstrainedDraw,
  type DirectedExclusion,
} from '@shared/engine/solver';
import type { AssignmentEdge } from '@shared/types';

function assertValidDerangement(
  participants: readonly string[],
  exclusions: readonly DirectedExclusion[],
  assignments: readonly AssignmentEdge[]
): void {
  expect(assignments).toHaveLength(participants.length);

  const givers = new Set<string>();
  const receivers = new Set<string>();
  const forbidden = new Set(exclusions.map((e) => pairKey(e.giverSub, e.receiverSub)));

  for (const edge of assignments) {
    expect(edge.giverSub).not.toBe(edge.receiverSub);
    expect(forbidden.has(pairKey(edge.giverSub, edge.receiverSub))).toBe(false);
    givers.add(edge.giverSub);
    receivers.add(edge.receiverSub);
  }

  expect(givers.size).toBe(participants.length);
  expect(receivers.size).toBe(participants.length);
  for (const p of participants) {
    expect(givers.has(p)).toBe(true);
    expect(receivers.has(p)).toBe(true);
  }
}

describe('Constrained Derangement Solver', () => {
  it('rejects groups smaller than 2 participants', () => {
    const res0 = solveConstrainedDraw([], [], createSeededRng(1));
    expect(res0.ok).toBe(false);
    if (!res0.ok) {
      expect(res0.diagnostic.feasible).toBe(false);
    }

    const res1 = solveConstrainedDraw(['alice'], [], createSeededRng(1));
    expect(res1.ok).toBe(false);
  });

  it('solves small groups (3 and 4 participants) cleanly', () => {
    const three = ['alice', 'bob', 'carol'];
    const res3 = solveConstrainedDraw(three, [], createSeededRng(42));
    expect(res3.ok).toBe(true);
    if (res3.ok) {
      assertValidDerangement(three, [], res3.assignments);
    }

    const four = ['alice', 'bob', 'carol', 'dave'];
    // Couples: (alice <-> bob), (carol <-> dave)
    const couples: DirectedExclusion[] = [
      { giverSub: 'alice', receiverSub: 'bob' },
      { giverSub: 'bob', receiverSub: 'alice' },
      { giverSub: 'carol', receiverSub: 'dave' },
      { giverSub: 'dave', receiverSub: 'carol' },
    ];
    const res4 = solveConstrainedDraw(four, couples, createSeededRng(7));
    expect(res4.ok).toBe(true);
    if (res4.ok) {
      assertValidDerangement(four, couples, res4.assignments);
    }
  });

  it('solves larger groups (25 participants) with dense symmetric and directed exclusions', () => {
    const people = Array.from({ length: 25 }, (_, i) => `user-${i + 1}`);
    const exclusions: DirectedExclusion[] = [];

    // 8 couples (symmetric exclusions)
    for (let i = 0; i < 16; i += 2) {
      exclusions.push({ giverSub: people[i], receiverSub: people[i + 1] });
      exclusions.push({ giverSub: people[i + 1], receiverSub: people[i] });
    }
    // Plus a directed last-year chain across all 25
    for (let i = 0; i < people.length; i++) {
      exclusions.push({
        giverSub: people[i],
        receiverSub: people[(i + 1) % people.length],
      });
    }

    for (let seed = 1; seed <= 5; seed++) {
      const res = solveConstrainedDraw(people, exclusions, createSeededRng(seed * 101));
      expect(res.ok).toBe(true);
      if (res.ok) {
        assertValidDerangement(people, exclusions, res.assignments);
      }
    }
  });

  it('finds a solution without deadlock on tightly constrained bipartite bottlenecks', () => {
    // 4 participants where P1 and P2 can ONLY give to P3, P4, while P3, P4 can give to anyone else.
    // A naive random shuffle often places P3->P1, P4->P2 or deadlocks if P1->P3 and P2->P3.
    const people = ['p1', 'p2', 'p3', 'p4'];
    const exclusions: DirectedExclusion[] = [
      { giverSub: 'p1', receiverSub: 'p2' },
      { giverSub: 'p2', receiverSub: 'p1' },
    ];

    for (let seed = 1; seed <= 20; seed++) {
      const res = solveConstrainedDraw(people, exclusions, createSeededRng(seed));
      expect(res.ok).toBe(true);
      if (res.ok) {
        assertValidDerangement(people, exclusions, res.assignments);
      }
    }
  });

  it('randomizes assignments across different seeds', () => {
    const people = ['a', 'b', 'c', 'd', 'e', 'f'];
    const serialized = new Set<string>();
    for (let seed = 1; seed <= 15; seed++) {
      const res = solveConstrainedDraw(people, [], createSeededRng(seed));
      expect(res.ok).toBe(true);
      if (res.ok) {
        const key = [...res.assignments]
          .sort((x, y) => x.giverSub.localeCompare(y.giverSub))
          .map((x) => `${x.giverSub}->${x.receiverSub}`)
          .join(',');
        serialized.add(key);
      }
    }
    expect(serialized.size).toBeGreaterThan(3);
  });

  it('detects impossible graphs and returns Hall violator bottleneck diagnostics', () => {
    // 4 participants: p1, p2, p3 all excluded from p1, p2, p3 -> all 3 can ONLY draw p4 (Hall violation: |S|=3, |N(S)|=1)
    const people = ['p1', 'p2', 'p3', 'p4'];
    const exclusions: DirectedExclusion[] = [
      { giverSub: 'p1', receiverSub: 'p2' },
      { giverSub: 'p1', receiverSub: 'p3' },
      { giverSub: 'p2', receiverSub: 'p1' },
      { giverSub: 'p2', receiverSub: 'p3' },
      { giverSub: 'p3', receiverSub: 'p1' },
      { giverSub: 'p3', receiverSub: 'p2' },
    ];

    const feasibility = checkConstraintFeasibility(people, exclusions, createSeededRng(1));
    expect(feasibility.feasible).toBe(false);
    expect(feasibility.bottleneckGivers).toBeDefined();
    expect(feasibility.bottleneckGivers?.length).toBeGreaterThanOrEqual(2);
    expect(feasibility.restrictedReceivers).toEqual(['p4']);
    expect(feasibility.reason).toContain("Hall's condition violated");
  });

  it('identifies zero-out-degree participants cleanly', () => {
    const people = ['a', 'b', 'c'];
    const exclusions: DirectedExclusion[] = [
      { giverSub: 'a', receiverSub: 'b' },
      { giverSub: 'a', receiverSub: 'c' },
    ];
    const res = solveConstrainedDraw(people, exclusions, createSeededRng(1));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostic.zeroOutDegree).toEqual(['a']);
    }
  });
});
