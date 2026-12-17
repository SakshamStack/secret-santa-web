import { describe, expect, it } from 'vitest';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import type { SendEmailCommand } from '@aws-sdk/client-ses';
import type { SecretSantaStore } from '@lambda/db';
import { createApiHandler } from '@lambda/handler';
import { createReminderHandler, type SesClientLike } from '@lambda/reminder';
import { createUnsubscribeToken } from '@lambda/unsubscribe';
import type {
  AssignmentEdge,
  AuditEntry,
  Exchange,
  GiverBudgetEntry,
  MatchRecord,
  ParticipantProfile,
} from '@shared/types';

class SesTestStore implements SecretSantaStore {
  exchanges = new Map<string, Exchange>();
  participants = new Map<string, Map<string, ParticipantProfile>>();
  matches = new Map<string, Map<string, MatchRecord>>();
  audits = new Map<string, AuditEntry[]>();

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
  async setParticipantEmailOptOut(exId: string, userSub: string, optOut: boolean) {
    const p = this.participants.get(exId)?.get(userSub);
    if (p) p.emailOptOut = optOut;
  }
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
    const m = new Map<string, MatchRecord>();
    for (const e of edges) m.set(e.giverSub, { ...e, assignedAt: drawnAt, version: 1 });
    this.matches.set(exId, m);
    await this.appendAuditEntry(exId, audit);
  }
  async getMyMatchOnly() { return null; }
  async getAllMatchesForDropoutSolver() { return []; }
  async commitBlindDropout() {}
  async seedDemoParticipants() {}
  async consumeBedrockQuota() { return { allowed: true, count: 1 }; }
  async refundBedrockQuota() {}
  async getGiverBudget(): Promise<GiverBudgetEntry | null> { return null; }
  async upsertGiverBudget() {}
}

describe('SES Reminders: Zero-Assignment Privacy, Unsubscribe & Sandbox Resilience', () => {
  it('sends zero-assignment emails, skips opted-out/demo users, and honors signed unsubscribe tokens', async () => {
    process.env.SES_FROM_EMAIL = 'santa-bot@verified.example.com';
    process.env.APP_BASE_URL = 'https://santa.example.com';
    process.env.API_BASE_URL = 'https://api.santa.example.com';

    const store = new SesTestStore();
    const sentEmails: Array<{ to: string[]; subject: string; text: string; html: string }> = [];

    const mockSes: SesClientLike = {
      async send(cmd: SendEmailCommand) {
        sentEmails.push({
          to: cmd.input.Destination?.ToAddresses ?? [],
          subject: cmd.input.Message?.Subject?.Data ?? '',
          text: cmd.input.Message?.Body?.Text?.Data ?? '',
          html: cmd.input.Message?.Body?.Html?.Data ?? '',
        });
        return {};
      },
    };

    const exId = 'ex-ses-1';
    await store.createExchangeWithOrganizer(
      {
        exchangeId: exId,
        name: 'Winter Friends 2026',
        organizerSub: 'alice-sub',
        joinCode: 'WIN26',
        budgetAmount: 50,
        currency: 'USD',
        deadline: '2026-12-23',
        status: 'DRAWN',
        createdAt: '2026-12-10T00:00:00Z',
      },
      {
        userSub: 'alice-sub',
        displayName: 'Alice SecretName',
        email: 'alice@example.com',
        city: 'Seattle',
        shippingAddress: '123 Secret St',
        wishlist: [{ id: 'w1', title: 'Secret Espresso Machine' }],
        wishlistCount: 1,
        hasAddress: true,
        status: 'ACTIVE',
        isOrganizer: true,
        emailOptOut: false,
      },
      { auditId: 'a0', eventType: 'CREATED', summary: 'ok', createdAt: '2026-12-10T00:00:00Z' }
    );

    await store.upsertParticipant(exId, {
      userSub: 'bob-sub',
      displayName: 'Bob RecipientName',
      email: 'bob@example.com',
      city: 'Austin',
      shippingAddress: '456 Private Ave',
      wishlist: [{ id: 'w2', title: 'Secret Mechanical Keyboard' }],
      wishlistCount: 1,
      hasAddress: true,
      status: 'ACTIVE',
      isOrganizer: false,
      emailOptOut: true, // Already opted out
    });

    await store.upsertParticipant(exId, {
      userSub: 'demo-seed-sub',
      displayName: 'Demo Person',
      email: 'demo@example.com',
      city: 'Denver',
      shippingAddress: '',
      wishlist: [],
      wishlistCount: 0,
      hasAddress: false,
      status: 'ACTIVE',
      isOrganizer: false,
      isDemoSeed: true,
    });

    const reminderHandler = createReminderHandler(store, mockSes);
    const res1 = await reminderHandler({ exchangeId: exId, reminderType: 'SHIPPING' });

    // Only Alice receives email; Bob (opted-out) & Demo user are skipped
    expect(res1.sentCount).toBe(1);
    expect(res1.skippedCount).toBe(2);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toEqual(['alice@example.com']);

    // Assert ZERO assignment data / names / wishlists / addresses appear in email
    const serialized = `${sentEmails[0].subject}\n${sentEmails[0].text}\n${sentEmails[0].html}`;
    expect(serialized).toContain('Winter Friends 2026');
    expect(serialized).toContain('/unsubscribe?token=');
    expect(serialized).not.toContain('Bob RecipientName');
    expect(serialized).not.toContain('Alice SecretName');
    expect(serialized).not.toContain('Secret Mechanical Keyboard');
    expect(serialized).not.toContain('Secret Espresso Machine');
    expect(serialized).not.toContain('456 Private Ave');

    // Now Alice clicks her signed unsubscribe link
    const apiHandler = createApiHandler(store);
    const validToken = createUnsubscribeToken(exId, 'alice-sub');

    const badUnsub = (await apiHandler({
      version: '2.0',
      rawPath: '/unsubscribe',
      queryStringParameters: { token: 'tampered.token' },
      headers: { accept: 'application/json' },
      requestContext: { http: { method: 'GET', path: '/unsubscribe' } },
    } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer)) as { statusCode: number };
    expect(badUnsub.statusCode).toBe(400);

    const goodUnsub = (await apiHandler({
      version: '2.0',
      rawPath: '/unsubscribe',
      queryStringParameters: { token: validToken },
      headers: { accept: 'application/json' },
      requestContext: { http: { method: 'GET', path: '/unsubscribe' } },
    } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer)) as { statusCode: number; body: string };
    expect(goodUnsub.statusCode).toBe(200);
    expect(JSON.parse(goodUnsub.body).unsubscribed).toBe(true);

    // Next scheduled reminder run skips Alice too
    const res2 = await reminderHandler({ exchangeId: exId, reminderType: 'EXCHANGE_DAY' });
    expect(res2.sentCount).toBe(0);
    expect(res2.skippedCount).toBe(3);
  });

  it('handles SES Sandbox MessageRejected errors non-fatally and logs to Blind Audit Log', async () => {
    process.env.SES_FROM_EMAIL = 'unverified@example.com';
    const store = new SesTestStore();
    const sandboxSes: SesClientLike = {
      async send() {
        const err = new Error('Email address is not verified.');
        err.name = 'MessageRejected';
        throw err;
      },
    };

    const exId = 'ex-ses-sandbox';
    await store.createExchangeWithOrganizer(
      {
        exchangeId: exId,
        name: 'Sandbox Test',
        organizerSub: 'u1',
        joinCode: 'SBX26',
        budgetAmount: 40,
        currency: 'USD',
        deadline: '2026-12-25',
        status: 'DRAWN',
        createdAt: '2026-12-10T00:00:00Z',
      },
      {
        userSub: 'u1',
        displayName: 'Org',
        email: 'org@example.com',
        city: 'NYC',
        shippingAddress: '',
        wishlist: [],
        wishlistCount: 0,
        hasAddress: false,
        status: 'ACTIVE',
        isOrganizer: true,
      },
      { auditId: 'a0', eventType: 'CREATED', summary: 'ok', createdAt: '2026-12-10T00:00:00Z' }
    );

    const reminderHandler = createReminderHandler(store, sandboxSes);
    const res = await reminderHandler({ exchangeId: exId, reminderType: 'SHIPPING' });
    expect(res.ok).toBe(true);
    expect(res.sandboxNotice).toContain('MessageRejected');
    const logs = await store.listAuditLog(exId);
    expect(logs.some((l) => l.eventType === 'REMINDER_SES_SANDBOX_NOTICE')).toBe(true);
  });
});
