import { describe, expect, it } from 'vitest';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import type { SecretSantaStore } from '@lambda/db';
import { createApiHandler } from '@lambda/handler';
import type {
  AssignmentEdge,
  AuditEntry,
  Exchange,
  GiverBudgetEntry,
  MatchRecord,
  ParticipantProfile,
} from '@shared/types';

class BudgetTestStore implements SecretSantaStore {
  exchanges = new Map<string, Exchange>();
  participants = new Map<string, Map<string, ParticipantProfile>>();
  budgets = new Map<string, GiverBudgetEntry>();
  audits = new Map<string, AuditEntry[]>();

  async createExchangeWithOrganizer(ex: Exchange, org: ParticipantProfile, audit: AuditEntry) {
    this.exchanges.set(ex.exchangeId, { ...ex });
    this.participants.set(ex.exchangeId, new Map([[org.userSub, { ...org }]]));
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
  async commitInitialDraw(exId: string, drawnAt: string, _edges: AssignmentEdge[], audit: AuditEntry) {
    const ex = this.exchanges.get(exId)!;
    ex.status = 'DRAWN';
    ex.drawnAt = drawnAt;
    await this.appendAuditEntry(exId, audit);
  }
  async getMyMatchOnly(): Promise<MatchRecord | null> { return null; }
  async getAllMatchesForDropoutSolver(): Promise<MatchRecord[]> { return []; }
  async commitBlindDropout() {}
  async seedDemoParticipants() {}
  async consumeBedrockQuota() { return { allowed: true, count: 1 }; }
  async refundBedrockQuota() {}
  async getGiverBudget(exchangeId: string, giverSub: string) {
    return this.budgets.get(`${exchangeId}#${giverSub}`) ?? null;
  }
  async upsertGiverBudget(entry: GiverBudgetEntry) {
    this.budgets.set(`${entry.exchangeId}#${entry.giverSub}`, { ...entry });
  }
}

function makeEvent(method: string, path: string, sub: string, body?: unknown) {
  return {
    version: '2.0',
    routeKey: `${method} ${path}`,
    rawPath: path,
    headers: { 'content-type': 'application/json' },
    requestContext: {
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'vitest' },
      authorizer: { jwt: { claims: { sub, email: `${sub}@example.com` }, scopes: ['openid'] } },
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

describe('Private Giver Budget Tracker & Interactive Wishlist Persistence', () => {
  it('isolates budget tracker strictly by Cognito sub and blocks organizer/others from reading or editing', async () => {
    const store = new BudgetTestStore();
    const handler = createApiHandler(store);

    const exId = 'ex-budget-1';
    await store.createExchangeWithOrganizer(
      {
        exchangeId: exId,
        name: 'Budget Isolation Test',
        organizerSub: 'org-sub',
        joinCode: 'BUD26',
        budgetAmount: 75,
        currency: 'USD',
        deadline: '2026-12-24',
        status: 'DRAWN',
        createdAt: '2026-12-10T00:00:00Z',
      },
      {
        userSub: 'org-sub',
        displayName: 'Organizer',
        email: 'org@example.com',
        city: 'NYC',
        shippingAddress: '',
        wishlist: [],
        wishlistCount: 0,
        hasAddress: false,
        status: 'ACTIVE',
        isOrganizer: true,
      },
      { auditId: 'a1', eventType: 'CREATED', summary: 'ok', createdAt: '2026-12-10T00:00:00Z' }
    );

    await store.upsertParticipant(exId, {
      userSub: 'giver-a',
      displayName: 'Giver A',
      email: 'a@example.com',
      city: 'Austin',
      shippingAddress: '',
      wishlist: [],
      wishlistCount: 0,
      hasAddress: false,
      status: 'ACTIVE',
      isOrganizer: false,
    });

    // Giver A saves private budget
    const putRes = (await handler(
      makeEvent('PUT', `/exchanges/${exId}/budget`, 'giver-a', {
        giftPrice: 42.5,
        shippingCost: 9.75,
        wrappingExtras: 4.25,
        notes: 'Wrapped in pine paper',
      })
    )) as { statusCode: number; body: string };
    expect(putRes.statusCode).toBe(200);
    expect(JSON.parse(putRes.body).budget.giftPrice).toBe(42.5);

    // Giver A reads their own budget back
    const getA = (await handler(
      makeEvent('GET', `/exchanges/${exId}/budget`, 'giver-a')
    )) as { statusCode: number; body: string };
    expect(getA.statusCode).toBe(200);
    expect(JSON.parse(getA.body).budget.notes).toBe('Wrapped in pine paper');

    // Organizer calls GET /budget -> sees ONLY their own empty budget (never Giver A's!)
    const getOrg = (await handler(
      makeEvent('GET', `/exchanges/${exId}/budget`, 'org-sub')
    )) as { statusCode: number; body: string };
    expect(getOrg.statusCode).toBe(200);
    const orgBudget = JSON.parse(getOrg.body).budget as GiverBudgetEntry;
    expect(orgBudget.giverSub).toBe('org-sub');
    expect(orgBudget.giftPrice).toBe(0);
    expect(orgBudget.notes).toBe('');

    // Outsider gets 403
    const outsiderGet = (await handler(
      makeEvent('GET', `/exchanges/${exId}/budget`, 'outsider-sub')
    )) as { statusCode: number };
    expect(outsiderGet.statusCode).toBe(403);
  });

  it('persists reordered wishlist items and isTopWish star flags via PUT /me', async () => {
    const store = new BudgetTestStore();
    const handler = createApiHandler(store);
    const exId = 'ex-wish-1';

    await store.createExchangeWithOrganizer(
      {
        exchangeId: exId,
        name: 'Wishlist Order Test',
        organizerSub: 'org-sub',
        joinCode: 'WISH26',
        budgetAmount: 80,
        currency: 'USD',
        deadline: '2026-12-24',
        status: 'OPEN',
        createdAt: '2026-12-10T00:00:00Z',
      },
      {
        userSub: 'org-sub',
        displayName: 'Org',
        email: 'org@example.com',
        city: 'Denver',
        shippingAddress: '101 Main St',
        wishlist: [],
        wishlistCount: 0,
        hasAddress: true,
        status: 'ACTIVE',
        isOrganizer: true,
      },
      { auditId: 'a1', eventType: 'CREATED', summary: 'ok', createdAt: '2026-12-10T00:00:00Z' }
    );

    const putWish = (await handler(
      makeEvent('PUT', `/exchanges/${exId}/me`, 'org-sub', {
        wishlist: [
          { id: 'item-2', title: 'Second First', estimatedPrice: 40, isTopWish: true },
          { id: 'item-1', title: 'First Second', estimatedPrice: 20, isTopWish: false },
        ],
        emailOptOut: true,
      })
    )) as { statusCode: number; body: string };

    expect(putWish.statusCode).toBe(200);
    const me = JSON.parse(putWish.body).me as ParticipantProfile;
    expect(me.wishlist[0].id).toBe('item-2');
    expect(me.wishlist[0].isTopWish).toBe(true);
    expect(me.wishlist[1].isTopWish).toBe(false);
    expect(me.emailOptOut).toBe(true);
  });
});
