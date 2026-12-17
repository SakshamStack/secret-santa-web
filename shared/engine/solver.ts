import type { AssignmentEdge, DrawSolveResult, FeasibilityResult } from '../types';
import { cryptoRandomInt, shuffleArray, type RandomIntFn } from './prng';

export interface DirectedExclusion {
  giverSub: string;
  receiverSub: string;
}

export function pairKey(giverSub: string, receiverSub: string): string {
  return `${giverSub}\u0000${receiverSub}`;
}

/**
 * Builds the directed exclusion lookup set and shuffled allowed adjacency lists
 * for all active participants (no self-loops, no forbidden pairs).
 */
export function buildAllowedAdjacency(
  participantSubs: readonly string[],
  exclusions: readonly DirectedExclusion[],
  rng: RandomIntFn = cryptoRandomInt
): {
  uniqueSubs: string[];
  excludedSet: Set<string>;
  adj: Map<string, string[]>;
} {
  const uniqueSubs = Array.from(new Set(participantSubs));
  const activeSet = new Set(uniqueSubs);
  const excludedSet = new Set<string>();

  for (const rule of exclusions) {
    if (activeSet.has(rule.giverSub) && activeSet.has(rule.receiverSub)) {
      excludedSet.add(pairKey(rule.giverSub, rule.receiverSub));
    }
  }

  const adj = new Map<string, string[]>();
  const shuffledSubs = shuffleArray(uniqueSubs, rng);

  for (const giver of shuffledSubs) {
    const allowed: string[] = [];
    for (const receiver of uniqueSubs) {
      if (giver !== receiver && !excludedSet.has(pairKey(giver, receiver))) {
        allowed.push(receiver);
      }
    }
    adj.set(giver, shuffleArray(allowed, rng));
  }

  return { uniqueSubs: shuffledSubs, excludedSet, adj };
}

/**
 * Randomized Hopcroft-Karp algorithm for maximum bipartite matching.
 * Runs in O(E * sqrt(V)) and is mathematically guaranteed to find a perfect
 * derangement whenever one exists, avoiding naive shuffle-and-retry deadlocks.
 */
function runHopcroftKarp(
  givers: readonly string[],
  receivers: readonly string[],
  adj: Map<string, string[]>
): {
  pairU: Map<string, string | null>;
  pairV: Map<string, string | null>;
  matchedCount: number;
} {
  const pairU = new Map<string, string | null>();
  const pairV = new Map<string, string | null>();
  const dist = new Map<string, number>();

  for (const u of givers) pairU.set(u, null);
  for (const v of receivers) pairV.set(v, null);

  const INF = Number.MAX_SAFE_INTEGER;

  function bfs(): boolean {
    const queue: string[] = [];
    let foundAugmentingPath = false;

    for (const u of givers) {
      if (pairU.get(u) === null) {
        dist.set(u, 0);
        queue.push(u);
      } else {
        dist.set(u, INF);
      }
    }

    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      const uDist = dist.get(u) ?? INF;
      const neighbors = adj.get(u) ?? [];

      for (const v of neighbors) {
        const matchedU = pairV.get(v) ?? null;
        if (matchedU === null) {
          foundAugmentingPath = true;
        } else if ((dist.get(matchedU) ?? INF) === INF) {
          dist.set(matchedU, uDist + 1);
          queue.push(matchedU);
        }
      }
    }

    return foundAugmentingPath;
  }

  function dfs(u: string): boolean {
    const uDist = dist.get(u) ?? INF;
    const neighbors = adj.get(u) ?? [];

    for (const v of neighbors) {
      const matchedU = pairV.get(v) ?? null;
      if (matchedU === null) {
        pairU.set(u, v);
        pairV.set(v, u);
        return true;
      }
      if ((dist.get(matchedU) ?? INF) === uDist + 1 && dfs(matchedU)) {
        pairU.set(u, v);
        pairV.set(v, u);
        return true;
      }
    }

    dist.set(u, INF);
    return false;
  }

  let matchedCount = 0;
  while (bfs()) {
    for (const u of givers) {
      if (pairU.get(u) === null && dfs(u)) {
        matchedCount++;
      }
    }
  }

  return { pairU, pairV, matchedCount };
}

/**
 * Extracts a mathematical Hall-violator witness (S in U with |N(S)| < |S|)
 * from a maximum bipartite matching that failed to reach size |U|.
 */
function buildImpossibilityDiagnostic(
  uniqueSubs: readonly string[],
  adj: Map<string, string[]>,
  pairU: Map<string, string | null>,
  pairV: Map<string, string | null>
): FeasibilityResult {
  const zeroOutDegree: string[] = [];
  const inDegree = new Map<string, number>();
  for (const sub of uniqueSubs) inDegree.set(sub, 0);

  for (const u of uniqueSubs) {
    const neighbors = adj.get(u) ?? [];
    if (neighbors.length === 0) {
      zeroOutDegree.push(u);
    }
    for (const v of neighbors) {
      inDegree.set(v, (inDegree.get(v) ?? 0) + 1);
    }
  }

  const zeroInDegree = uniqueSubs.filter((sub) => (inDegree.get(sub) ?? 0) === 0);

  const visitedU = new Set<string>();
  const visitedV = new Set<string>();
  const queue: string[] = [];

  for (const u of uniqueSubs) {
    if (pairU.get(u) === null) {
      visitedU.add(u);
      queue.push(u);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    for (const v of adj.get(u) ?? []) {
      if (!visitedV.has(v)) {
        visitedV.add(v);
        const matchedU = pairV.get(v) ?? null;
        if (matchedU !== null && !visitedU.has(matchedU)) {
          visitedU.add(matchedU);
          queue.push(matchedU);
        }
      }
    }
  }

  const bottleneckGivers = Array.from(visitedU);
  const restrictedReceivers = Array.from(visitedV);

  let reason: string;
  if (zeroOutDegree.length > 0) {
    reason = `${zeroOutDegree.length} participant(s) have no eligible recipients after applying exclusions.`;
  } else if (zeroInDegree.length > 0) {
    reason = `${zeroInDegree.length} participant(s) cannot be drawn by anyone after applying exclusions.`;
  } else {
    reason = `Hall's condition violated: ${bottleneckGivers.length} giver(s) collectively share only ${restrictedReceivers.length} eligible recipient(s).`;
  }

  return {
    feasible: false,
    participantCount: uniqueSubs.length,
    reason,
    bottleneckGivers,
    restrictedReceivers,
    zeroOutDegree,
    zeroInDegree,
  };
}

/**
 * Solves for a valid constrained Secret Santa derangement where:
 * - No participant draws themselves.
 * - No forbidden pair (giverSub, receiverSub) is assigned.
 * - Every active participant gives once and receives once.
 */
export function solveConstrainedDraw(
  participantSubs: readonly string[],
  exclusions: readonly DirectedExclusion[],
  rng: RandomIntFn = cryptoRandomInt
): DrawSolveResult {
  const uniqueSubs = Array.from(new Set(participantSubs));
  if (uniqueSubs.length < 2) {
    return {
      ok: false,
      diagnostic: {
        feasible: false,
        participantCount: uniqueSubs.length,
        reason: 'At least 2 active participants are required to run a Secret Santa draw.',
      },
    };
  }

  const { uniqueSubs: givers, adj } = buildAllowedAdjacency(uniqueSubs, exclusions, rng);
  const receivers = shuffleArray(uniqueSubs, rng);
  const { pairU, pairV, matchedCount } = runHopcroftKarp(givers, receivers, adj);

  if (matchedCount < givers.length) {
    return {
      ok: false,
      diagnostic: buildImpossibilityDiagnostic(givers, adj, pairU, pairV),
    };
  }

  const assignments: AssignmentEdge[] = [];
  for (const giverSub of givers) {
    const receiverSub = pairU.get(giverSub);
    if (!receiverSub) {
      throw new Error(`Invariant error: missing match for ${giverSub} despite full matching`);
    }
    assignments.push({ giverSub, receiverSub });
  }

  return { ok: true, assignments };
}

/**
 * Checks whether the current participant + exclusion graph has at least one valid draw.
 */
export function checkConstraintFeasibility(
  participantSubs: readonly string[],
  exclusions: readonly DirectedExclusion[],
  rng: RandomIntFn = cryptoRandomInt
): FeasibilityResult {
  const result = solveConstrainedDraw(participantSubs, exclusions, rng);
  if (result.ok) {
    return {
      feasible: true,
      participantCount: result.assignments.length,
    };
  }
  return result.diagnostic;
}
