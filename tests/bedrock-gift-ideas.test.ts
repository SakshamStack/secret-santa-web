import { describe, expect, it } from 'vitest';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import type { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { BedrockClientLike } from '@lambda/bedrock';
import type { SecretSantaStore } from '@lambda/db';
import { createApiHandler } from '@lambda/handler';
import type {
  AssignmentEdge,
  AuditEntry,
  Exchange,
  ExclusionRule,
  GiverBudgetEntry,
  MatchRecord,
  ParticipantProfile,
} from '@shared/types';

class BedrockTestStore implements SecretSantaStore {
  exchanges = new Map<string, Exchange>();
  participants = new Map<string, Map<string, ParticipantProfile>>();
  matches = new Map<string, Map<string, MatchRecord>>();
  audits = new Map<string, AuditEntry[]>();
  rateLimits = new Map<string, number>();

  async createExchangeWithOrganizer(ex: Exchange, org: ParticipantProfile, audit: AuditEntry) {
    this.exchanges.set(ex.exchangeId, { ...ex });
    this.participants.set(ex.exchangeId, new Map([[org.userSub, { ...org }]]));
    this.matches.set(ex.exchangeId, new Map());
    this.audits.set(ex.exchangeId, [audit]);
  }
  async listExchangesForUser() { return []; }
  async getExchange(id: string) { return this.exchanges.get(id) ?? null; }
  async getExchangeByJoinCode() { return null; }
  async updateExchangeMetadata() {}
  async getParticipant(exId: string, sub: string) {
    return this.participants.get(exId)?.get(sub) ?? null;
  }
  async upsertParticipant(exId: string, p: ParticipantProfile) {
    let map = this.participants.get(exId);
    if (!map) { map = new Map(); this.participants.set(exId, map); }
    map.set(p.userSub, { ...p });
  }
  async setParticipantEmailOptOut() {}
  async listParticipants(exId: string) {
    return Array.from(this.participants.get(exId)?.values() ?? []);
  }
  async listExclusions() { return []; }
  async putExclusionRules() {}
  async deleteExclusionRule() {}
  async listAuditLog(exId: string) { return this.audits.get(exId) ?? []; }
  async appendAuditEntry(exId: string, e: AuditEntry) {
    const arr = this.audits.get(exId) ?? [];
    arr.push(e);
    this.audits.set(exId, arr);
  }
  async commitInitialDraw(exId: string, drawnAt: string, edges: AssignmentEdge[], audit: AuditEntry) {
    const ex = this.exchanges.get(exId)!;
    ex.status = 'DRAWN';
    ex.drawnAt = drawnAt;
    const m = new Map<string, MatchRecord>();
    for (const e of edges) {
      m.set(e.giverSub, { ...e, assignedAt: drawnAt, version: 1 });
    }
    this.matches.set(exId, m);
    await this.appendAuditEntry(exId, audit);
  }
  async getMyMatchOnly(exId: string, sub: string) {
    return this.matches.get(exId)?.get(sub) ?? null;
  }
  async getAllMatchesForDropoutSolver(exId: string) {
    return Array.from(this.matches.get(exId)?.values() ?? []);
  }
  async commitBlindDropout() {}
  async seedDemoParticipants() {}
  async consumeBedrockQuota(userSub: string, utcDate: string, limit: number) {
    const key = `${userSub}#${utcDate}`;
    const cur = this.rateLimits.get(key) ?? 0;
    if (cur >= limit) return { allowed: false, count: limit };
    const next = cur + 1;
    this.rateLimits.set(key, next);
    return { allowed: true, count: next };
  }
  async refundBedrockQuota(userSub: string, utcDate: string) {
    const key = `${userSub}#${utcDate}`;
    const cur = this.rateLimits.get(key) ?? 0;
    if (cur > 0) this.rateLimits.set(key, cur - 1);
  }
  async getGiverBudget(): Promise<GiverBudgetEntry | null> { return null; }
  async upsertGiverBudget() {}
}

function makeJwtEvent(method: string, path: string, sub: string, email: string) {
  return {
    version: '2.0',
    routeKey: `${method} ${path}`,
    rawPath: path,
    rawQueryString: '',
    headers: { 'content-type': 'application/json' },
    requestContext: {
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'vitest' },
      authorizer: { jwt: { claims: { sub, email, name: 'Giver Name' }, scopes: ['openid'] } },
    },
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

describe('Bedrock Gift Ideas: Rate Limit & Zero-PII Prompt Privacy', () => {
  it('enforces 3/UTC-day limit, returns 429 on 4th request, resets on next UTC day, and leaks zero PII to Bedrock', async () => {
    const store = new BedrockTestStore();
    const capturedInputs: unknown[] = [];

    const mockBedrock: BedrockClientLike = {
      async send(cmd: ConverseCommand) {
        capturedInputs.push(cmd.input);
        return {
          output: {
            message: {
              content: [
                {
                  text: JSON.stringify([
                    { title: 'Pour-over Kettle', estimatedPrice: '45 USD', rationale: 'Matches coffee interest.' },
                    { title: 'Ceramic Mug', estimatedPrice: '28 USD', rationale: 'Cozy daily use.' },
                    { title: 'Single Origin Beans', estimatedPrice: '22 USD', rationale: 'Great pairing.' },
                    { title: 'Coffee Scale', estimatedPrice: '35 USD', rationale: 'Precision brew.' },
                    { title: 'Travel Tumbler', estimatedPrice: '30 USD', rationale: 'For commutes.' },
                  ]),
                },
              ],
            },
          },
        };
      },
    };

    let currentNow = new Date('2026-12-17T18:00:00Z');
    const handler = createApiHandler(store, {
      bedrockClient: mockBedrock,
      nowFn: () => currentNow,
    });

    const exId = 'ex-bedrock-1';
    await store.createExchangeWithOrganizer(
      {
        exchangeId: exId,
        name: 'Secret Crew',
        organizerSub: 'giver-sub-secret-123',
        joinCode: 'SNOW26',
        budgetAmount: 60,
        currency: 'USD',
        deadline: '2026-12-24',
        status: 'OPEN',
        createdAt: currentNow.toISOString(),
      },
      {
        userSub: 'giver-sub-secret-123',
        displayName: 'Alice Giver',
        email: 'alice.giver@example.com',
        city: 'Boston, MA',
        shippingAddress: '100 Beacon St, Boston, MA',
        wishlist: [],
        wishlistCount: 0,
        hasAddress: true,
        status: 'ACTIVE',
        isOrganizer: true,
      },
      { auditId: 'a1', eventType: 'CREATED', summary: 'created', createdAt: currentNow.toISOString() }
    );

    await store.upsertParticipant(exId, {
      userSub: 'giftee-sub-999',
      displayName: 'Bob Giftee',
      email: 'bob.giftee@example.com',
      city: 'Seattle, WA',
      shippingAddress: '742 Evergreen Terrace, Apt 99, Seattle, WA',
      allergiesNotes: 'No hazelnuts',
      wishlist: [
        { id: 'w1', title: 'Espresso Grinder', estimatedPrice: 55, notes: 'Matte black', isTopWish: true },
      ],
      wishlistCount: 1,
      hasAddress: true,
      status: 'ACTIVE',
      isOrganizer: false,
    });

    await store.commitInitialDraw(
      exId,
      currentNow.toISOString(),
      [
        { giverSub: 'giver-sub-secret-123', receiverSub: 'giftee-sub-999' },
        { giverSub: 'giftee-sub-999', receiverSub: 'giver-sub-secret-123' },
      ],
      { auditId: 'a2', eventType: 'DRAW', summary: 'drawn', createdAt: currentNow.toISOString() }
    );

    // Requests 1, 2, 3 succeed
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = (await handler(
        makeJwtEvent('POST', `/exchanges/${exId}/gift-ideas`, 'giver-sub-secret-123', 'alice.giver@example.com')
      )) as { statusCode: number; body: string };
      expect(res.statusCode).toBe(200);
      const parsed = JSON.parse(res.body);
      expect(parsed.ideas).toHaveLength(5);
      expect(parsed.remainingToday).toBe(3 - attempt);
    }

    // Request 4 on same UTC day returns 429
    const fourth = (await handler(
      makeJwtEvent('POST', `/exchanges/${exId}/gift-ideas`, 'giver-sub-secret-123', 'alice.giver@example.com')
    )) as { statusCode: number; body: string };
    expect(fourth.statusCode).toBe(429);
    expect(JSON.parse(fourth.body).remainingToday).toBe(0);

    // Verify zero PII in the exact ConverseCommand input sent to Bedrock
    expect(capturedInputs).toHaveLength(3);
    const serializedPrompt = JSON.stringify(capturedInputs[0]);
    expect(serializedPrompt).toContain('Espresso Grinder');
    expect(serializedPrompt).toContain('60 USD');
    expect(serializedPrompt).toContain('No hazelnuts');
    // Must NEVER leak giver or giftee PII or assignment IDs
    expect(serializedPrompt).not.toContain('giver-sub-secret-123');
    expect(serializedPrompt).not.toContain('giftee-sub-999');
    expect(serializedPrompt).not.toContain('Alice Giver');
    expect(serializedPrompt).not.toContain('alice.giver@example.com');
    expect(serializedPrompt).not.toContain('Bob Giftee');
    expect(serializedPrompt).not.toContain('bob.giftee@example.com');
    expect(serializedPrompt).not.toContain('742 Evergreen Terrace');
    expect(serializedPrompt).not.toContain('Seattle, WA');

    // Advancing to next UTC day resets quota
    currentNow = new Date('2026-12-18T00:05:00Z');
    const nextDayRes = (await handler(
      makeJwtEvent('POST', `/exchanges/${exId}/gift-ideas`, 'giver-sub-secret-123', 'alice.giver@example.com')
    )) as { statusCode: number; body: string };
    expect(nextDayRes.statusCode).toBe(200);
    expect(JSON.parse(nextDayRes.body).remainingToday).toBe(2);
  });

  it('refunds quota and returns friendly fallback ideas when Bedrock throws', async () => {
    const store = new BedrockTestStore();
    const failingBedrock: BedrockClientLike = {
      async send() {
        const err = new Error('Too many requests');
        err.name = 'ThrottlingException';
        throw err;
      },
    };
    const now = new Date('2026-12-17T18:00:00Z');
    const handler = createApiHandler(store, { bedrockClient: failingBedrock, nowFn: () => now });

    const exId = 'ex-bedrock-fallback';
    await store.createExchangeWithOrganizer(
      {
        exchangeId: exId,
        name: 'Fallback Test',
        organizerSub: 'u1',
        joinCode: 'FALL26',
        budgetAmount: 50,
        currency: 'USD',
        deadline: '2026-12-24',
        status: 'OPEN',
        createdAt: now.toISOString(),
      },
      {
        userSub: 'u1',
        displayName: 'User One',
        email: 'u1@example.com',
        city: 'NYC',
        shippingAddress: '',
        wishlist: [],
        wishlistCount: 0,
        hasAddress: false,
        status: 'ACTIVE',
        isOrganizer: true,
      },
      { auditId: 'a1', eventType: 'CREATED', summary: 'created', createdAt: now.toISOString() }
    );
    await store.upsertParticipant(exId, {
      userSub: 'u2',
      displayName: 'User Two',
      email: 'u2@example.com',
      city: 'LA',
      shippingAddress: '',
      wishlist: [{ id: 'w1', title: 'Book' }],
      wishlistCount: 1,
      hasAddress: false,
      status: 'ACTIVE',
      isOrganizer: false,
    });
    await store.commitInitialDraw(
      exId,
      now.toISOString(),
      [
        { giverSub: 'u1', receiverSub: 'u2' },
        { giverSub: 'u2', receiverSub: 'u1' },
      ],
      { auditId: 'a2', eventType: 'DRAW', summary: 'drawn', createdAt: now.toISOString() }
    );

    const res = (await handler(
      makeJwtEvent('POST', `/exchanges/${exId}/gift-ideas`, 'u1', 'u1@example.com')
    )) as { statusCode: number; body: string };
    expect(res.statusCode).toBe(200);
    const parsed = JSON.parse(res.body);
    expect(parsed.fallbackUsed).toBe(true);
    expect(parsed.ideas.length).toBeGreaterThan(0);
    // Token refunded so still 3 remaining
    expect(parsed.remainingToday).toBe(3);
  });
});
