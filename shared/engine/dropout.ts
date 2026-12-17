import type { AssignmentEdge, DropoutResolution } from '../types';
import { cryptoRandomInt, shuffleArray, type RandomIntFn } from './prng';
import { pairKey, solveConstrainedDraw, type DirectedExclusion } from './solver';

interface FlowEdge {
  to: number;
  rev: number;
  cap: number;
  cost: number;
}

/**
 * Tier 3: Minimum-Perturbation Re-Solve using Minimum-Cost Maximum-Flow (SPFA).
 * Allowed edges preserved from the previous matching have cost 0; new edges have cost 1.
 * Finds a valid derangement on remainingSubs that strictly minimizes the number of
 * Santas whose match changes.
 */
function solveMinimumPerturbationFlow(
  remainingSubs: readonly string[],
  oldMatchByGiver: Map<string, string>,
  excludedSet: Set<string>,
  rng: RandomIntFn
): AssignmentEdge[] | null {
  const m = remainingSubs.length;
  const SOURCE = 0;
  const SINK = 2 * m + 1;
  const totalNodes = 2 * m + 2;

  const graph: FlowEdge[][] = Array.from({ length: totalNodes }, () => []);

  function addEdge(from: number, to: number, cap: number, cost: number): void {
    const fwd: FlowEdge = { to, rev: graph[to].length, cap, cost };
    const bwd: FlowEdge = { to: from, rev: graph[from].length, cap: 0, cost: -cost };
    graph[from].push(fwd);
    graph[to].push(bwd);
  }

  for (let i = 0; i < m; i++) {
    addEdge(SOURCE, 1 + i, 1, 0);
    addEdge(1 + m + i, SINK, 1, 0);
  }

  const indexMap = new Map<string, number>();
  remainingSubs.forEach((sub, idx) => indexMap.set(sub, idx));

  const giverIndices = shuffleArray(
    Array.from({ length: m }, (_, i) => i),
    rng
  );

  for (const i of giverIndices) {
    const giver = remainingSubs[i];
    const oldReceiver = oldMatchByGiver.get(giver);
    const receiverOrder = shuffleArray(
      Array.from({ length: m }, (_, j) => j),
      rng
    );

    // Add preserved edge first (cost 0), then new allowed edges (cost 1)
    const prioritized = [...receiverOrder].sort((ja, jb) => {
      const va = remainingSubs[ja] === oldReceiver ? 0 : 1;
      const vb = remainingSubs[jb] === oldReceiver ? 0 : 1;
      return va - vb;
    });

    for (const j of prioritized) {
      const receiver = remainingSubs[j];
      if (giver === receiver || excludedSet.has(pairKey(giver, receiver))) {
        continue;
      }
      const cost = oldReceiver === receiver ? 0 : 1;
      addEdge(1 + i, 1 + m + j, 1, cost);
    }
  }

  let flow = 0;
  const INF = Number.MAX_SAFE_INTEGER;

  while (flow < m) {
    const dist = new Array<number>(totalNodes).fill(INF);
    const parentNode = new Array<number>(totalNodes).fill(-1);
    const parentEdge = new Array<number>(totalNodes).fill(-1);
    const inQueue = new Array<boolean>(totalNodes).fill(false);

    dist[SOURCE] = 0;
    const queue: number[] = [SOURCE];
    inQueue[SOURCE] = true;

    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      inQueue[u] = false;

      const edges = graph[u];
      for (let idx = 0; idx < edges.length; idx++) {
        const edge = edges[idx];
        if (edge.cap > 0 && dist[u] !== INF && dist[u] + edge.cost < dist[edge.to]) {
          dist[edge.to] = dist[u] + edge.cost;
          parentNode[edge.to] = u;
          parentEdge[edge.to] = idx;
          if (!inQueue[edge.to]) {
            queue.push(edge.to);
            inQueue[edge.to] = true;
          }
        }
      }
    }

    if (dist[SINK] === INF) {
      return null;
    }

    // Augment 1 unit along the minimum-cost path
    let cur = SINK;
    while (cur !== SOURCE) {
      const p = parentNode[cur];
      const eIdx = parentEdge[cur];
      const fwd = graph[p][eIdx];
      fwd.cap -= 1;
      graph[cur][fwd.rev].cap += 1;
      cur = p;
    }
    flow += 1;
  }

  const result: AssignmentEdge[] = [];
  for (let i = 0; i < m; i++) {
    const u = 1 + i;
    let assignedReceiver: string | null = null;
    for (const edge of graph[u]) {
      if (edge.to >= 1 + m && edge.to < 1 + 2 * m && edge.cap === 0) {
        assignedReceiver = remainingSubs[edge.to - (1 + m)];
        break;
      }
    }
    if (!assignedReceiver) {
      return null;
    }
    result.push({
      giverSub: remainingSubs[i],
      receiverSub: assignedReceiver,
    });
  }

  return result;
}

/**
 * Resolves a late post-draw dropout using the 3-tier blind reassignment protocol:
 *  - Tier 1 (Surgical Splice): Reassign A -> C when A -> B -> C and (A, C) is valid.
 *  - Tier 2 (Minimal 2-Swap): Find active edge X -> Y where (A, Y) and (X, C) are valid.
 *  - Tier 3 (Minimum-Perturbation Re-Solve): Min-cost max-flow preserving maximal existing matches.
 */
export function resolveBlindDropout(
  activeParticipantSubs: readonly string[],
  currentMatches: readonly AssignmentEdge[],
  exclusions: readonly DirectedExclusion[],
  droppedOutSub: string,
  rng: RandomIntFn = cryptoRandomInt
): DropoutResolution {
  const uniqueActive = Array.from(new Set(activeParticipantSubs));
  if (!uniqueActive.includes(droppedOutSub)) {
    return {
      ok: false,
      diagnostic: {
        feasible: false,
        participantCount: uniqueActive.length,
        reason: 'Participant is not an active member of this draw.',
      },
    };
  }

  const matchByGiver = new Map<string, string>();
  const giverByReceiver = new Map<string, string>();

  for (const edge of currentMatches) {
    matchByGiver.set(edge.giverSub, edge.receiverSub);
    giverByReceiver.set(edge.receiverSub, edge.giverSub);
  }

  const giverOfDropped = giverByReceiver.get(droppedOutSub); // A in A -> B
  const receiverOfDropped = matchByGiver.get(droppedOutSub); // C in B -> C

  if (!giverOfDropped || !receiverOfDropped) {
    return {
      ok: false,
      diagnostic: {
        feasible: false,
        participantCount: uniqueActive.length,
        reason: 'Current draw state is incomplete for the dropped-out participant.',
      },
    };
  }

  const remainingSubs = uniqueActive.filter((sub) => sub !== droppedOutSub);
  if (remainingSubs.length < 2) {
    return {
      ok: false,
      diagnostic: {
        feasible: false,
        participantCount: remainingSubs.length,
        reason: 'Fewer than 2 active participants remain after dropout; draw cannot continue.',
      },
    };
  }

  const remainingSet = new Set(remainingSubs);
  const excludedSet = new Set<string>();
  for (const rule of exclusions) {
    if (remainingSet.has(rule.giverSub) && remainingSet.has(rule.receiverSub)) {
      excludedSet.add(pairKey(rule.giverSub, rule.receiverSub));
    }
  }

  const isAllowed = (giver: string, receiver: string): boolean =>
    giver !== receiver && !excludedSet.has(pairKey(giver, receiver));

  // Tier 1: Minimal Surgical Splice (A -> C)
  if (isAllowed(giverOfDropped, receiverOfDropped)) {
    return {
      ok: true,
      tier: 1,
      updatedAssignments: [
        { giverSub: giverOfDropped, receiverSub: receiverOfDropped },
      ],
      affectedGiverSubs: [giverOfDropped],
      removedGiverSub: droppedOutSub,
      auditSummary: 'Dropout resolved via Tier 1 Surgical Splice: 1 Santa silently reassigned.',
    };
  }

  // Tier 2: Minimal 2-Swap (find X -> Y such that A -> Y and X -> C are valid)
  const swapCandidates: AssignmentEdge[] = [];
  for (const edge of currentMatches) {
    const x = edge.giverSub;
    const y = edge.receiverSub;
    if (
      x === droppedOutSub ||
      x === giverOfDropped ||
      y === droppedOutSub ||
      y === receiverOfDropped
    ) {
      continue;
    }
    if (isAllowed(giverOfDropped, y) && isAllowed(x, receiverOfDropped)) {
      swapCandidates.push({ giverSub: x, receiverSub: y });
    }
  }

  if (swapCandidates.length > 0) {
    const chosen = shuffleArray(swapCandidates, rng)[0];
    return {
      ok: true,
      tier: 2,
      updatedAssignments: [
        { giverSub: giverOfDropped, receiverSub: chosen.receiverSub },
        { giverSub: chosen.giverSub, receiverSub: receiverOfDropped },
      ],
      affectedGiverSubs: [giverOfDropped, chosen.giverSub],
      removedGiverSub: droppedOutSub,
      auditSummary: 'Dropout resolved via Tier 2 Minimal 2-Swap: 2 Santas silently reassigned.',
    };
  }

  // Tier 3: Minimum-Perturbation Re-Solve
  const minPerturbMatch = solveMinimumPerturbationFlow(
    remainingSubs,
    matchByGiver,
    excludedSet,
    rng
  );

  if (!minPerturbMatch) {
    const fallbackCheck = solveConstrainedDraw(remainingSubs, exclusions, rng);
    return {
      ok: false,
      diagnostic: fallbackCheck.ok
        ? {
            feasible: false,
            participantCount: remainingSubs.length,
            reason: 'No valid reassignment exists after dropout.',
          }
        : fallbackCheck.diagnostic,
    };
  }

  const updatedAssignments = minPerturbMatch.filter(
    (edge) => matchByGiver.get(edge.giverSub) !== edge.receiverSub
  );
  const affectedGiverSubs = updatedAssignments.map((edge) => edge.giverSub);

  return {
    ok: true,
    tier: 3,
    updatedAssignments,
    affectedGiverSubs,
    removedGiverSub: droppedOutSub,
    auditSummary: `Dropout resolved via Tier 3 Minimum-Perturbation Re-Solve: ${affectedGiverSubs.length} Santa(s) silently reassigned.`,
  };
}
