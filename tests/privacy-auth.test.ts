import { describe, expect, it } from 'vitest';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { createApiHandler } from '@lambda/handler';
import type { SecretSantaStore } from '@lambda/db';
import type {
  AssignmentEdge,
  AuditEntry,
  Exchange,
  ExclusionRule,
  MatchRecord,
  ParticipantProfile,
} from '@shared/types';

class InMemorySecretSantaStore implements SecretSantaStore {
  private exchanges = new Map<string, Exchange>();
  private participants = new Map<string, Map<string, ParticipantProfile>>();
  private exclusions = new Map<string, Map<string, ExclusionRule>>();
  private matches = new Map<string, Map<string, MatchRecord>>();
  private audits = new Map<string, AuditEntry[]>();

  async createExchangeWithOrganizer(
    exchange: Exchange,
    organizerParticipant: ParticipantProfile,
    auditEntry: AuditEntry
  ): Promise<void> {
    this.exchanges.set(exchange.exchangeId, { ...exchange });
    this.participants.set(
      exchange.exchangeId,
      new Map([[organizerParticipant.userSub, { ...organizerParticipant }]])
    );
    this.exclusions.set(exchange.exchangeId, new Map());
    this.matches.set(exchange.exchangeId, new Map());
    this.audits.set(exchange.exchangeId, [auditEntry]);
  }

  async listExchangesForUser(userSub: string): Promise<Exchange[]> {
    const out: Exchange[] = [];
    for (const [exId, pMap] of this.participants.entries()) {
      if (pMap.has(userSub)) {
        const ex = this.exchanges.get(exId);
        if (ex) out.push(ex);
      }
    }
    return out;
  }

  async getExchange(exchangeId: string): Promise<Exchange | null> {
    return this.exchanges.get(exchangeId) ?? null;
  }

  async getExchangeByJoinCode(joinCode: string): Promise<Exchange | null> {
    for (const ex of this.exchanges.values()) {
      if (ex.joinCode === joinCode.toUpperCase()) return ex;
    }
    return null;
  }

  async getParticipant(
    exchangeId: string,
    userSub: string
  ): Promise<ParticipantProfile | null> {
    return this.participants.get(exchangeId)?.get(userSub) ?? null;
  }

  async upsertParticipant(
    exchangeId: string,
    participant: ParticipantProfile
  ): Promise<void> {
    let pMap = this.participants.get(exchangeId);
    if (!pMap) {
      pMap = new Map();
      this.participants.set(exchangeId, pMap);
    }
    pMap.set(participant.userSub, { ...participant });
  }

  async listParticipants(exchangeId: string): Promise<ParticipantProfile[]> {
    return Array.from(this.participants.get(exchangeId)?.values() ?? []);
  }

  async listExclusions(exchangeId: string): Promise<ExclusionRule[]> {
    return Array.from(this.exclusions.get(exchangeId)?.values() ?? []);
  }

  async putExclusionRules(exchangeId: string, rules: ExclusionRule[]): Promise<void> {
    let eMap = this.exclusions.get(exchangeId);
    if (!eMap) {
      eMap = new Map();
      this.exclusions.set(exchangeId, eMap);
    }
    for (const r of rules) {
      eMap.set(`${r.giverSub}#${r.receiverSub}`, { ...r });
    }
  }

  async deleteExclusionRule(
    exchangeId: string,
    giverSub: string,
    receiverSub: string
  ): Promise<void> {
    this.exclusions.get(exchangeId)?.delete(`${giverSub}#${receiverSub}`);
  }

  async listAuditLog(exchangeId: string): Promise<AuditEntry[]> {
    return [...(this.audits.get(exchangeId) ?? [])].reverse();
  }

  async appendAuditEntry(exchangeId: string, entry: AuditEntry): Promise<void> {
    const list = this.audits.get(exchangeId) ?? [];
    list.push(entry);
    this.audits.set(exchangeId, list);
  }

  async commitInitialDraw(
    exchangeId: string,
    drawnAt: string,
    assignments: AssignmentEdge[],
    auditEntry: AuditEntry
  ): Promise<void> {
    const ex = this.exchanges.get(exchangeId);
    if (!ex || ex.status !== 'OPEN') throw new Error('Invalid state');
    ex.status = 'DRAWN';
    ex.drawnAt = drawnAt;

    const mMap = new Map<string, MatchRecord>();
    for (const edge of assignments) {
      mMap.set(edge.giverSub, {
        giverSub: edge.giverSub,
        receiverSub: edge.receiverSub,
        assignedAt: drawnAt,
        version: 1,
        updateReason: 'INITIAL_DRAW',
      });
    }
    this.matches.set(exchangeId, mMap);
    await this.appendAuditEntry(exchangeId, auditEntry);
  }

  async getMyMatchOnly(exchangeId: string, callerSub: string): Promise<MatchRecord | null> {
    return this.matches.get(exchangeId)?.get(callerSub) ?? null;
  }

  async getAllMatchesForDropoutSolver(exchangeId: string): Promise<MatchRecord[]> {
    return Array.from(this.matches.get(exchangeId)?.values() ?? []);
  }

  async commitBlindDropout(params: {
    exchangeId: string;
    removedGiverSub: string;
    updatedAssignments: Array<{ giverSub: string; receiverSub: string; nextVersion: number }>;
    nowIso: string;
    auditEntry: AuditEntry;
  }): Promise<void> {
    const pMap = this.participants.get(params.exchangeId)!;
    const mMap = this.matches.get(params.exchangeId)!;

    const dropped = pMap.get(params.removedGiverSub)!;
    dropped.status = 'DROPPED_OUT';
    mMap.delete(params.removedGiverSub);

    for (const u of params.updatedAssignments) {
      mMap.set(u.giverSub, {
        giverSub: u.giverSub,
        receiverSub: u.receiverSub,
        assignedAt: params.nowIso,
        version: u.nextVersion,
        updateReason: 'BLIND_DROPOUT_REASSIGNMENT',
      });
      const giver = pMap.get(u.giverSub)!;
      giver.matchVersion = u.nextVersion;
      giver.matchUpdatedAt = params.nowIso;
    }

    await this.appendAuditEntry(params.exchangeId, params.auditEntry);
  }

  async seedDemoParticipants(
    exchangeId: string,
    participants: ParticipantProfile[],
    exclusions: ExclusionRule[],
    auditEntry: AuditEntry
  ): Promise<void> {
    for (const p of participants) {
      await this.upsertParticipant(exchangeId, p);
    }
    await this.putExclusionRules(exchangeId, exclusions);
    await this.appendAuditEntry(exchangeId, auditEntry);
  }

  async updateExchangeMetadata(): Promise<void> {}

  async setParticipantEmailOptOut(
    exchangeId: string,
    userSub: string,
    optOut: boolean
  ): Promise<void> {
    const p = this.participants.get(exchangeId)?.get(userSub);
    if (p) p.emailOptOut = optOut;
  }

  async consumeBedrockQuota(): Promise<{ allowed: boolean; count: number }> {
    return { allowed: true, count: 1 };
  }

  async refundBedrockQuota(): Promise<void> {}

  async getGiverBudget(): Promise<null> {
    return null;
  }

  async upsertGiverBudget(): Promise<void> {}
}

function makeEvent(params: {
  method: string;
  path: string;
  sub?: string;
  email?: string;
  body?: unknown;
}): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    version: '2.0',
    routeKey: `${params.method} ${params.path}`,
    rawPath: params.path,
    rawQueryString: '',
    headers: { 'content-type': 'application/json' },
    requestContext: {
      accountId: '123456789012',
      apiId: 'test-api',
      domainName: 'test.execute-api.us-east-1.amazonaws.com',
      domainPrefix: 'test',
      http: {
        method: params.method,
        path: params.path,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest',
      },
      requestId: 'req-1',
      routeKey: `${params.method} ${params.path}`,
      stage: '$default',
      time: '17/Dec/2026:12:00:00 +0000',
      timeEpoch: 1797508800000,
      authorizer: {
        jwt: {
          claims: params.sub
            ? {
                sub: params.sub,
                email: params.email ?? `${params.sub}@example.com`,
              }
            : ({} as Record<string, string>),
          scopes: ['openid'],
        },
      },
    },
    body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
    isBase64Encoded: false,
  } as APIGatewayProxyEventV2WithJWTAuthorizer;
}

function parseRes(res: unknown): { statusCode: number; body: Record<string, unknown> } {
  const r = res as { statusCode: number; body: string };
  return { statusCode: r.statusCode, body: JSON.parse(r.body) };
}

describe('Zero-Knowledge Privacy & JWT Authorization', () => {
  it('rejects requests without a verified Cognito JWT sub', async () => {
    const handler = createApiHandler(new InMemorySecretSantaStore());
    const res = parseRes(await handler(makeEvent({ method: 'GET', path: '/exchanges' })));
    expect(res.statusCode).toBe(401);
  });

  it('prevents non-participants and spoofed user queries from accessing exchange or match data', async () => {
    const store = new InMemorySecretSantaStore();
    const handler = createApiHandler(store);

    const createRes = parseRes(
      await handler(
        makeEvent({
          method: 'POST',
          path: '/exchanges',
          sub: 'org-sub',
          body: {
            name: 'Winter 2026',
            budgetAmount: 50,
            currency: 'USD',
            deadline: '2026-12-24',
            displayName: 'Organizer',
          },
        })
      )
    );
    expect(createRes.statusCode).toBe(201);
    const exchange = createRes.body.exchange as Exchange;

    // Outsider cannot read exchange or my-match
    const outsiderGet = parseRes(
      await handler(
        makeEvent({
          method: 'GET',
          path: `/exchanges/${exchange.exchangeId}`,
          sub: 'outsider-sub',
        })
      )
    );
    expect(outsiderGet.statusCode).toBe(403);

    const outsiderMatch = parseRes(
      await handler(
        makeEvent({
          method: 'GET',
          path: `/exchanges/${exchange.exchangeId}/my-match`,
          sub: 'outsider-sub',
        })
      )
    );
    expect(outsiderMatch.statusCode).toBe(403);
  });

  it('keeps full assignments hidden from organizer across seed, draw, overview, my-match, and blind dropout', async () => {
    const store = new InMemorySecretSantaStore();
    const handler = createApiHandler(store);

    const createRes = parseRes(
      await handler(
        makeEvent({
          method: 'POST',
          path: '/exchanges',
          sub: 'org-sub',
          body: {
            name: 'Cross-City Friends',
            budgetAmount: 60,
            currency: 'USD',
            deadline: '2026-12-22',
            displayName: 'Alex (Org)',
            city: 'Boston, MA',
            shippingAddress: '100 Beacon St, Boston, MA',
          },
        })
      )
    );
    const exchange = createRes.body.exchange as Exchange;

    // Demo seed via organizer
    const seedRes = parseRes(
      await handler(
        makeEvent({
          method: 'POST',
          path: `/exchanges/${exchange.exchangeId}/demo-seed`,
          sub: 'org-sub',
        })
      )
    );
    expect(seedRes.statusCode).toBe(200);
    expect(seedRes.body.seededParticipants).toBe(7);

    // Non-organizer cannot run draw
    const unauthDraw = parseRes(
      await handler(
        makeEvent({
          method: 'POST',
          path: `/exchanges/${exchange.exchangeId}/draw`,
          sub: 'demo-maya-seattle',
        })
      )
    );
    expect(unauthDraw.statusCode).toBe(403);

    // Organizer runs draw -> response must NOT include any assignments or recipient names
    const drawRes = parseRes(
      await handler(
        makeEvent({
          method: 'POST',
          path: `/exchanges/${exchange.exchangeId}/draw`,
          sub: 'org-sub',
        })
      )
    );
    expect(drawRes.statusCode).toBe(200);
    const serializedDraw = JSON.stringify(drawRes.body);
    expect(serializedDraw).not.toContain('receiverSub');
    expect(serializedDraw).not.toContain('assignments');
    expect(serializedDraw).not.toContain('demo-maya-seattle');

    // Exchange overview never exposes shippingAddress or matches
    const overviewRes = parseRes(
      await handler(
        makeEvent({
          method: 'GET',
          path: `/exchanges/${exchange.exchangeId}`,
          sub: 'org-sub',
        })
      )
    );
    expect(overviewRes.statusCode).toBe(200);
    const participants = overviewRes.body.participants as Array<Record<string, unknown>>;
    for (const p of participants) {
      expect(p.shippingAddress).toBeUndefined();
      expect(p.receiverSub).toBeUndefined();
    }

    // Organizer calls /my-match -> sees ONLY their own single assigned recipient
    const orgMatch = parseRes(
      await handler(
        makeEvent({
          method: 'GET',
          path: `/exchanges/${exchange.exchangeId}/my-match`,
          sub: 'org-sub',
        })
      )
    );
    expect(orgMatch.statusCode).toBe(200);
    expect(orgMatch.body.assigned).toBe(true);
    const recipient = orgMatch.body.recipient as Record<string, unknown>;
    expect(recipient.displayName).toBeDefined();
    expect(recipient.displayName).not.toBe('Alex (Org)');

    // Organizer marks Maya dropped out -> response is strictly anonymized
    const dropoutRes = parseRes(
      await handler(
        makeEvent({
          method: 'POST',
          path: `/exchanges/${exchange.exchangeId}/participants/demo-maya-seattle/dropout`,
          sub: 'org-sub',
        })
      )
    );
    expect(dropoutRes.statusCode).toBe(200);
    expect(dropoutRes.body.resolved).toBe(true);
    const serializedDropout = JSON.stringify(dropoutRes.body);
    expect(serializedDropout).not.toContain('affectedGiverSubs');
    expect(serializedDropout).not.toContain('updatedAssignments');
    expect(serializedDropout).not.toContain('receiverSub');
    expect(String(dropoutRes.body.summary)).toContain('without exposing any matches');
  });
});
