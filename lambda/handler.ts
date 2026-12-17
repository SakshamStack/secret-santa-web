import { randomInt, randomUUID } from 'crypto';
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyResultV2,
} from 'aws-lambda';
import { resolveBlindDropout } from '@shared/engine/dropout';
import { checkConstraintFeasibility, solveConstrainedDraw } from '@shared/engine/solver';
import type {
  AuditEntry,
  CurrencyCode,
  Exchange,
  ExclusionRule,
  GiftIdeasResponse,
  GiverBudgetEntry,
  MyMatchResponse,
  ParticipantProfile,
  ParticipantPublic,
  WishlistItem,
} from '@shared/types';
import { HttpError, requireAuthenticatedCaller } from './auth';
import { generateGiftIdeasWithBedrock, type BedrockClientLike } from './bedrock';
import { DynamoSecretSantaStore, type SecretSantaStore } from './db';
import { syncExchangeReminderSchedules, type SchedulerClientLike } from './scheduler';
import { buildDemoSeedData } from './seeder';
import { verifyUnsubscribeToken } from './unsubscribe';

const VALID_CURRENCIES: ReadonlySet<string> = new Set([
  'USD',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'INR',
  'JPY',
]);

const BEDROCK_DAILY_LIMIT = 3;

export interface HandlerDeps {
  bedrockClient?: BedrockClientLike;
  schedulerClient?: SchedulerClientLike;
  nowFn?: () => Date;
}

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

function htmlResponse(statusCode: number, html: string): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    },
    body: html,
  };
}

function parseBody<T>(rawBody: string | undefined): T {
  if (!rawBody) {
    throw new HttpError(400, 'Request body is required.');
  }
  try {
    return JSON.parse(rawBody) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON in request body.');
  }
}

function generateJoinCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[randomInt(0, alphabet.length)];
  }
  return code;
}

function toPublicParticipant(p: ParticipantProfile): ParticipantPublic {
  return {
    userSub: p.userSub,
    displayName: p.displayName,
    city: p.city,
    status: p.status,
    isOrganizer: p.isOrganizer,
    wishlistCount: p.wishlist?.length ?? 0,
    hasAddress: Boolean(p.shippingAddress && p.shippingAddress.trim().length > 0),
    matchVersion: p.matchVersion,
    matchUpdatedAt: p.matchUpdatedAt,
    isDemoSeed: p.isDemoSeed,
  };
}

function sanitizeWishlist(items: unknown, budgetAmount: number): WishlistItem[] {
  if (!Array.isArray(items)) {
    throw new HttpError(400, 'wishlist must be an array.');
  }
  if (items.length > 25) {
    throw new HttpError(400, 'wishlist cannot exceed 25 items.');
  }

  return items.map((raw) => {
    if (!raw || typeof raw !== 'object') {
      throw new HttpError(400, 'Each wishlist item must be an object.');
    }
    const item = raw as Record<string, unknown>;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) {
      throw new HttpError(400, 'Each wishlist item requires a non-empty title.');
    }

    let estimatedPrice: number | undefined;
    if (
      item.estimatedPrice !== undefined &&
      item.estimatedPrice !== null &&
      item.estimatedPrice !== ''
    ) {
      const parsed = Number(item.estimatedPrice);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new HttpError(400, `Invalid estimatedPrice for "${title}".`);
      }
      if (parsed > budgetAmount) {
        throw new HttpError(
          400,
          `Wishlist item "${title}" (${parsed}) exceeds exchange budget (${budgetAmount}).`
        );
      }
      estimatedPrice = Math.round(parsed * 100) / 100;
    }

    let url: string | undefined;
    if (typeof item.url === 'string' && item.url.trim().length > 0) {
      const trimmed = item.url.trim();
      if (!/^https?:\/\//i.test(trimmed)) {
        throw new HttpError(
          400,
          `Wishlist URL for "${title}" must start with http:// or https://`
        );
      }
      url = trimmed;
    }

    return {
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : randomUUID(),
      title: title.slice(0, 140),
      url,
      estimatedPrice,
      notes:
        typeof item.notes === 'string' && item.notes.trim()
          ? item.notes.trim().slice(0, 300)
          : undefined,
      isTopWish: Boolean(item.isTopWish),
    };
  });
}

function createAuditEntry(
  eventType: string,
  summary: string,
  extra?: { affectedCount?: number; tierUsed?: number },
  now: Date = new Date()
): AuditEntry {
  return {
    auditId: randomUUID(),
    eventType,
    summary,
    affectedCount: extra?.affectedCount,
    tierUsed: extra?.tierUsed,
    createdAt: now.toISOString(),
  };
}

function getNextUtcMidnightIso(now: Date): string {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0)
  );
  return next.toISOString();
}

function inferUrlsFromEvent(event: APIGatewayProxyEventV2WithJWTAuthorizer): {
  apiBaseUrl?: string;
  appBaseUrl?: string;
} {
  const domain = event.requestContext?.domainName;
  const apiBaseUrl = domain ? `https://${domain}` : undefined;
  const originHeader = event.headers?.origin || event.headers?.Origin;
  return {
    apiBaseUrl,
    appBaseUrl: originHeader || process.env.APP_BASE_URL,
  };
}

export function createApiHandler(store: SecretSantaStore, deps: HandlerDeps = {}) {
  const nowFn = deps.nowFn ?? (() => new Date());

  return async function handleEvent(
    event: APIGatewayProxyEventV2WithJWTAuthorizer
  ): Promise<APIGatewayProxyResultV2> {
    try {
      const method = event.requestContext?.http?.method?.toUpperCase() ?? 'GET';
      const rawPath = event.rawPath ?? '/';

      // Unauthenticated one-click email unsubscribe endpoint (verified via HMAC token)
      if (method === 'GET' && rawPath === '/unsubscribe') {
        const token = event.queryStringParameters?.token ?? '';
        const payload = verifyUnsubscribeToken(token);
        const wantsJson = String(event.headers?.accept || '').includes('application/json');

        if (!payload) {
          if (wantsJson) {
            return jsonResponse(400, { error: 'Invalid or expired unsubscribe token.' });
          }
          return htmlResponse(
            400,
            '<html><body style="font-family:system-ui;padding:40px;background:#0B1530;color:#fff;"><h1>Invalid Unsubscribe Link</h1><p>This unsubscribe token is invalid or malformed.</p></body></html>'
          );
        }

        const participant = await store.getParticipant(
          payload.exchangeId,
          payload.userSub
        );
        if (!participant) {
          if (wantsJson) {
            return jsonResponse(404, { error: 'Participant not found.' });
          }
          return htmlResponse(
            404,
            '<html><body style="font-family:system-ui;padding:40px;background:#0B1530;color:#fff;"><h1>Participant Not Found</h1></body></html>'
          );
        }

        await store.setParticipantEmailOptOut(payload.exchangeId, payload.userSub, true);
        await store.appendAuditEntry(
          payload.exchangeId,
          createAuditEntry(
            'EMAIL_OPT_OUT',
            'A participant opted out of scheduled email reminders.',
            undefined,
            nowFn()
          )
        );

        if (wantsJson) {
          return jsonResponse(200, {
            unsubscribed: true,
            exchangeId: payload.exchangeId,
          });
        }
        return htmlResponse(
          200,
          '<html><body style="font-family:system-ui;padding:40px;background:#0B1530;color:#fff;max-width:520px;margin:0 auto;"><h1 style="color:#F5C451;">You are unsubscribed</h1><p>You will no longer receive scheduled email reminders for this exchange. You can re-enable them anytime in your exchange profile.</p></body></html>'
        );
      }

      const caller = requireAuthenticatedCaller(event);

      // GET /exchanges
      if (method === 'GET' && rawPath === '/exchanges') {
        const exchanges = await store.listExchangesForUser(caller.sub);
        return jsonResponse(200, { exchanges });
      }

      // POST /exchanges
      if (method === 'POST' && rawPath === '/exchanges') {
        const body = parseBody<{
          name?: string;
          budgetAmount?: number;
          currency?: string;
          deadline?: string;
          themeNotes?: string;
          displayName?: string;
          city?: string;
          shippingAddress?: string;
          shippingReminderDaysBefore?: number;
        }>(event.body);

        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length < 2) {
          throw new HttpError(400, 'Exchange name must be at least 2 characters.');
        }

        const budgetAmount = Number(body.budgetAmount);
        if (!Number.isFinite(budgetAmount) || budgetAmount <= 0) {
          throw new HttpError(400, 'budgetAmount must be a positive number.');
        }

        const currency = (body.currency ?? 'USD').toUpperCase();
        if (!VALID_CURRENCIES.has(currency)) {
          throw new HttpError(400, `Unsupported currency: ${currency}`);
        }

        const deadline = typeof body.deadline === 'string' ? body.deadline.trim() : '';
        if (!deadline) {
          throw new HttpError(400, 'Exchange/shipping deadline is required.');
        }

        const daysBefore = Math.min(
          30,
          Math.max(1, Number(body.shippingReminderDaysBefore ?? 5) || 5)
        );
        const now = nowFn();
        const nowIso = now.toISOString();
        const exchangeId = randomUUID();
        const exchange: Exchange = {
          exchangeId,
          name: name.slice(0, 120),
          organizerSub: caller.sub,
          joinCode: generateJoinCode(),
          budgetAmount: Math.round(budgetAmount * 100) / 100,
          currency: currency as CurrencyCode,
          deadline,
          themeNotes:
            typeof body.themeNotes === 'string' && body.themeNotes.trim()
              ? body.themeNotes.trim().slice(0, 500)
              : undefined,
          status: 'OPEN',
          createdAt: nowIso,
          shippingReminderDaysBefore: daysBefore,
          remindersEnabled: true,
        };

        const urls = inferUrlsFromEvent(event);
        const sched = await syncExchangeReminderSchedules(exchange, {
          daysBeforeShipping: daysBefore,
          apiBaseUrl: urls.apiBaseUrl,
          appBaseUrl: urls.appBaseUrl,
          client: deps.schedulerClient,
        });
        exchange.shippingReminderAt = sched.shippingReminderAt;
        exchange.exchangeDayReminderAt = sched.exchangeDayReminderAt;
        exchange.shippingScheduleName = sched.shippingScheduleName;
        exchange.exchangeDayScheduleName = sched.exchangeDayScheduleName;

        const organizerProfile: ParticipantProfile = {
          userSub: caller.sub,
          displayName: (body.displayName?.trim() || caller.displayName).slice(0, 80),
          email: caller.email,
          city: body.city?.trim() || '',
          shippingAddress: body.shippingAddress?.trim() || '',
          wishlist: [],
          wishlistCount: 0,
          hasAddress: Boolean(body.shippingAddress?.trim()),
          status: 'ACTIVE',
          isOrganizer: true,
          emailOptOut: false,
        };

        const audit = createAuditEntry(
          'EXCHANGE_CREATED',
          `Exchange "${exchange.name}" created. Invite code generated.`,
          undefined,
          now
        );

        await store.createExchangeWithOrganizer(exchange, organizerProfile, audit);
        return jsonResponse(201, { exchange });
      }

      // POST /exchanges/join
      if (method === 'POST' && rawPath === '/exchanges/join') {
        const body = parseBody<{
          joinCode?: string;
          displayName?: string;
          city?: string;
          shippingAddress?: string;
        }>(event.body);

        const joinCode =
          typeof body.joinCode === 'string' ? body.joinCode.trim().toUpperCase() : '';
        if (!joinCode) {
          throw new HttpError(400, 'joinCode is required.');
        }

        const exchange = await store.getExchangeByJoinCode(joinCode);
        if (!exchange) {
          throw new HttpError(404, 'No Secret Santa exchange found for that invite code.');
        }

        const existing = await store.getParticipant(exchange.exchangeId, caller.sub);
        if (existing) {
          return jsonResponse(200, { exchange, alreadyJoined: true });
        }

        if (exchange.status !== 'OPEN') {
          throw new HttpError(
            409,
            'This exchange has already completed its draw and is closed to new participants.'
          );
        }

        const profile: ParticipantProfile = {
          userSub: caller.sub,
          displayName: (body.displayName?.trim() || caller.displayName).slice(0, 80),
          email: caller.email,
          city: body.city?.trim() || '',
          shippingAddress: body.shippingAddress?.trim() || '',
          wishlist: [],
          wishlistCount: 0,
          hasAddress: Boolean(body.shippingAddress?.trim()),
          status: 'ACTIVE',
          isOrganizer: exchange.organizerSub === caller.sub,
          emailOptOut: false,
        };

        await store.upsertParticipant(exchange.exchangeId, profile);
        await store.appendAuditEntry(
          exchange.exchangeId,
          createAuditEntry(
            'PARTICIPANT_JOINED',
            'A new friend joined the exchange.',
            undefined,
            nowFn()
          )
        );

        return jsonResponse(200, { exchange, alreadyJoined: false });
      }

      // Match /exchanges/{id}/... routes
      const matchRoute = rawPath.match(/^\/exchanges\/([^/]+)(?:\/(.*))?$/);
      if (!matchRoute) {
        throw new HttpError(404, `Route not found: ${method} ${rawPath}`);
      }

      const exchangeId = decodeURIComponent(matchRoute[1]);
      const subRoute = matchRoute[2] ?? '';

      const exchange = await store.getExchange(exchangeId);
      if (!exchange) {
        throw new HttpError(404, 'Exchange not found.');
      }

      const callerParticipant = await store.getParticipant(exchangeId, caller.sub);
      const isOrganizer = exchange.organizerSub === caller.sub;
      if (!callerParticipant && !isOrganizer) {
        throw new HttpError(403, 'Forbidden: you are not a participant of this exchange.');
      }

      // GET /exchanges/{id}
      if (method === 'GET' && subRoute === '') {
        const [participants, exclusions, auditLog] = await Promise.all([
          store.listParticipants(exchangeId),
          store.listExclusions(exchangeId),
          store.listAuditLog(exchangeId),
        ]);

        return jsonResponse(200, {
          exchange,
          isOrganizer,
          me: callerParticipant,
          participants: participants.map(toPublicParticipant),
          exclusions,
          auditLog,
        });
      }

      // PUT /exchanges/{id}/me
      if (method === 'PUT' && subRoute === 'me') {
        if (!callerParticipant) {
          throw new HttpError(403, 'Forbidden: participant profile not found.');
        }
        const body = parseBody<{
          displayName?: string;
          city?: string;
          shippingAddress?: string;
          allergiesNotes?: string;
          wishlist?: unknown;
          emailOptOut?: boolean;
        }>(event.body);

        const nextWishlist =
          body.wishlist !== undefined
            ? sanitizeWishlist(body.wishlist, exchange.budgetAmount)
            : callerParticipant.wishlist ?? [];

        const nextAddress =
          body.shippingAddress !== undefined
            ? body.shippingAddress.trim().slice(0, 300)
            : callerParticipant.shippingAddress;

        const updated: ParticipantProfile = {
          ...callerParticipant,
          displayName:
            typeof body.displayName === 'string' && body.displayName.trim()
              ? body.displayName.trim().slice(0, 80)
              : callerParticipant.displayName,
          city:
            typeof body.city === 'string'
              ? body.city.trim().slice(0, 100)
              : callerParticipant.city,
          shippingAddress: nextAddress,
          hasAddress: nextAddress.length > 0,
          allergiesNotes:
            typeof body.allergiesNotes === 'string'
              ? body.allergiesNotes.trim().slice(0, 500)
              : callerParticipant.allergiesNotes,
          wishlist: nextWishlist,
          wishlistCount: nextWishlist.length,
          emailOptOut:
            body.emailOptOut !== undefined
              ? Boolean(body.emailOptOut)
              : callerParticipant.emailOptOut,
        };

        await store.upsertParticipant(exchangeId, updated);
        return jsonResponse(200, { me: updated });
      }

      // PUT /exchanges/{id}/schedules (organizer reminder configuration)
      if (method === 'PUT' && subRoute === 'schedules') {
        if (!isOrganizer) {
          throw new HttpError(403, 'Only the organizer can configure reminder schedules.');
        }
        const body = parseBody<{ shippingReminderDaysBefore?: number }>(event.body);
        const daysBefore = Math.min(
          30,
          Math.max(1, Number(body.shippingReminderDaysBefore ?? 5) || 5)
        );
        const urls = inferUrlsFromEvent(event);
        const sched = await syncExchangeReminderSchedules(exchange, {
          daysBeforeShipping: daysBefore,
          apiBaseUrl: urls.apiBaseUrl,
          appBaseUrl: urls.appBaseUrl,
          client: deps.schedulerClient,
        });

        await store.updateExchangeMetadata(exchangeId, {
          shippingReminderDaysBefore: daysBefore,
          shippingReminderAt: sched.shippingReminderAt,
          exchangeDayReminderAt: sched.exchangeDayReminderAt,
          shippingScheduleName: sched.shippingScheduleName,
          exchangeDayScheduleName: sched.exchangeDayScheduleName,
          remindersEnabled: true,
        });

        return jsonResponse(200, {
          shippingReminderDaysBefore: daysBefore,
          ...sched,
        });
      }

      // POST /exchanges/{id}/exclusions
      if (method === 'POST' && subRoute === 'exclusions') {
        if (!isOrganizer) {
          throw new HttpError(403, 'Only the group organizer can manage exclusion rules.');
        }
        if (exchange.status !== 'OPEN') {
          throw new HttpError(409, 'Exclusions cannot be modified after the draw.');
        }

        const body = parseBody<{
          giverSub?: string;
          receiverSub?: string;
          ruleType?: 'SYMMETRIC' | 'DIRECTED';
        }>(event.body);

        const giverSub = body.giverSub?.trim() ?? '';
        const receiverSub = body.receiverSub?.trim() ?? '';
        const ruleType = body.ruleType === 'SYMMETRIC' ? 'SYMMETRIC' : 'DIRECTED';

        if (!giverSub || !receiverSub || giverSub === receiverSub) {
          throw new HttpError(400, 'Two distinct participant IDs are required for an exclusion.');
        }

        const participants = await store.listParticipants(exchangeId);
        const activeSubs = new Set(
          participants.filter((p) => p.status === 'ACTIVE').map((p) => p.userSub)
        );
        if (!activeSubs.has(giverSub) || !activeSubs.has(receiverSub)) {
          throw new HttpError(400, 'Both participants must be active members of this exchange.');
        }

        const pairGroupId = ruleType === 'SYMMETRIC' ? randomUUID() : undefined;
        const rules: ExclusionRule[] = [
          {
            ruleId: randomUUID(),
            giverSub,
            receiverSub,
            ruleType,
            pairGroupId,
          },
        ];

        if (ruleType === 'SYMMETRIC') {
          rules.push({
            ruleId: randomUUID(),
            giverSub: receiverSub,
            receiverSub: giverSub,
            ruleType: 'SYMMETRIC',
            pairGroupId,
          });
        }

        await store.putExclusionRules(exchangeId, rules);
        return jsonResponse(201, { rules });
      }

      // DELETE /exchanges/{id}/exclusions
      if (method === 'DELETE' && subRoute === 'exclusions') {
        if (!isOrganizer) {
          throw new HttpError(403, 'Only the group organizer can manage exclusion rules.');
        }
        if (exchange.status !== 'OPEN') {
          throw new HttpError(409, 'Exclusions cannot be modified after the draw.');
        }

        const body = parseBody<{
          giverSub?: string;
          receiverSub?: string;
          symmetric?: boolean;
        }>(event.body);

        const giverSub = body.giverSub?.trim() ?? '';
        const receiverSub = body.receiverSub?.trim() ?? '';
        if (!giverSub || !receiverSub) {
          throw new HttpError(400, 'giverSub and receiverSub are required.');
        }

        await store.deleteExclusionRule(exchangeId, giverSub, receiverSub);
        if (body.symmetric) {
          await store.deleteExclusionRule(exchangeId, receiverSub, giverSub);
        }
        return jsonResponse(200, { deleted: true });
      }

      // GET /exchanges/{id}/feasibility
      if (method === 'GET' && subRoute === 'feasibility') {
        if (!isOrganizer) {
          throw new HttpError(403, 'Only the group organizer can check draw feasibility.');
        }

        const [participants, exclusions] = await Promise.all([
          store.listParticipants(exchangeId),
          store.listExclusions(exchangeId),
        ]);

        const activeSubs = participants
          .filter((p) => p.status === 'ACTIVE')
          .map((p) => p.userSub);

        const feasibility = checkConstraintFeasibility(activeSubs, exclusions);
        return jsonResponse(200, { feasibility });
      }

      // POST /exchanges/{id}/draw
      if (method === 'POST' && subRoute === 'draw') {
        if (!isOrganizer) {
          throw new HttpError(403, 'Only the group organizer can run the Secret Santa draw.');
        }
        if (exchange.status !== 'OPEN') {
          throw new HttpError(409, 'Draw has already been completed for this exchange.');
        }

        const [participants, exclusions] = await Promise.all([
          store.listParticipants(exchangeId),
          store.listExclusions(exchangeId),
        ]);

        const activeSubs = participants
          .filter((p) => p.status === 'ACTIVE')
          .map((p) => p.userSub);

        const solveResult = solveConstrainedDraw(activeSubs, exclusions);
        if (!solveResult.ok) {
          return jsonResponse(422, {
            error: 'Impossible constraint set: no valid Secret Santa assignment exists.',
            diagnostic: solveResult.diagnostic,
          });
        }

        const now = nowFn();
        const nowIso = now.toISOString();
        const audit = createAuditEntry(
          'DRAW_COMMITTED',
          `Draw Verified & Committed for ${activeSubs.length} participants — Zero Assignments Exposed.`,
          { affectedCount: activeSubs.length },
          now
        );

        await store.commitInitialDraw(exchangeId, nowIso, solveResult.assignments, audit);

        // Ensure EventBridge Scheduler reminders are synced post-draw
        const urls = inferUrlsFromEvent(event);
        const sched = await syncExchangeReminderSchedules(exchange, {
          daysBeforeShipping: exchange.shippingReminderDaysBefore ?? 5,
          apiBaseUrl: urls.apiBaseUrl,
          appBaseUrl: urls.appBaseUrl,
          client: deps.schedulerClient,
        });
        await store.updateExchangeMetadata(exchangeId, {
          shippingReminderAt: sched.shippingReminderAt,
          exchangeDayReminderAt: sched.exchangeDayReminderAt,
          shippingScheduleName: sched.shippingScheduleName,
          exchangeDayScheduleName: sched.exchangeDayScheduleName,
          remindersEnabled: true,
        });

        // STRICT ZERO-KNOWLEDGE: Never return assignments in the draw response!
        return jsonResponse(200, {
          status: 'DRAWN',
          drawnAt: nowIso,
          participantCount: activeSubs.length,
          auditEntry: audit,
        });
      }

      // GET /exchanges/{id}/my-match
      if (method === 'GET' && subRoute === 'my-match') {
        if (exchange.status !== 'DRAWN') {
          const response: MyMatchResponse = {
            assigned: false,
            exchangeStatus: exchange.status,
          };
          return jsonResponse(200, response);
        }

        if (!callerParticipant || callerParticipant.status === 'DROPPED_OUT') {
          const response: MyMatchResponse = {
            assigned: false,
            exchangeStatus: exchange.status,
          };
          return jsonResponse(200, response);
        }

        const myMatch = await store.getMyMatchOnly(exchangeId, caller.sub);
        if (!myMatch) {
          const response: MyMatchResponse = {
            assigned: false,
            exchangeStatus: exchange.status,
          };
          return jsonResponse(200, response);
        }

        const recipient = await store.getParticipant(exchangeId, myMatch.receiverSub);
        if (!recipient) {
          throw new HttpError(500, 'Assigned recipient record missing.');
        }

        const response: MyMatchResponse = {
          assigned: true,
          exchangeStatus: exchange.status,
          version: myMatch.version,
          matchUpdatedAt:
            myMatch.version > 1 ? callerParticipant.matchUpdatedAt ?? myMatch.assignedAt : undefined,
          updateReason: myMatch.version > 1 ? myMatch.updateReason : undefined,
          recipient: {
            displayName: recipient.displayName,
            city: recipient.city,
            shippingAddress: recipient.shippingAddress,
            wishlist: recipient.wishlist ?? [],
            allergiesNotes: recipient.allergiesNotes,
          },
        };

        return jsonResponse(200, response);
      }

      // POST /exchanges/{id}/gift-ideas (Bedrock ConverseCommand + 3/UTC-day limit)
      if (method === 'POST' && subRoute === 'gift-ideas') {
        if (exchange.status !== 'DRAWN') {
          throw new HttpError(409, 'Gift ideas are available once the draw is complete.');
        }
        if (!callerParticipant || callerParticipant.status === 'DROPPED_OUT') {
          throw new HttpError(403, 'Active participant membership is required.');
        }

        const myMatch = await store.getMyMatchOnly(exchangeId, caller.sub);
        if (!myMatch) {
          throw new HttpError(404, 'No match assignment found for your account.');
        }

        const recipient = await store.getParticipant(exchangeId, myMatch.receiverSub);
        if (!recipient) {
          throw new HttpError(500, 'Assigned recipient record missing.');
        }

        const now = nowFn();
        const utcDate = now.toISOString().slice(0, 10);
        const resetAtUtc = getNextUtcMidnightIso(now);
        const ttlEpochSeconds = Math.floor(now.getTime() / 1000) + 48 * 3600;

        const quota = await store.consumeBedrockQuota(
          caller.sub,
          utcDate,
          BEDROCK_DAILY_LIMIT,
          ttlEpochSeconds
        );

        if (!quota.allowed) {
          return jsonResponse(429, {
            error: `Daily Gift Ideas limit (${BEDROCK_DAILY_LIMIT} requests per UTC day) reached.`,
            dailyLimit: BEDROCK_DAILY_LIMIT,
            remainingToday: 0,
            resetAtUtc,
          });
        }

        const aiRes = await generateGiftIdeasWithBedrock(
          {
            budgetAmount: exchange.budgetAmount,
            currency: exchange.currency,
            wishlist: recipient.wishlist ?? [],
            allergiesNotes: recipient.allergiesNotes,
          },
          deps.bedrockClient
        );

        if (!aiRes.ok) {
          // Refund quota token when Bedrock fails or returns unparseable output
          await store.refundBedrockQuota(caller.sub, utcDate);
          const payload: GiftIdeasResponse = {
            ideas: aiRes.fallbackIdeas,
            remainingToday: Math.max(0, BEDROCK_DAILY_LIMIT - (quota.count - 1)),
            dailyLimit: BEDROCK_DAILY_LIMIT,
            resetAtUtc,
            fallbackUsed: true,
            notice: aiRes.reason,
          };
          return jsonResponse(200, payload);
        }

        const payload: GiftIdeasResponse = {
          ideas: aiRes.ideas,
          remainingToday: Math.max(0, BEDROCK_DAILY_LIMIT - quota.count),
          dailyLimit: BEDROCK_DAILY_LIMIT,
          resetAtUtc,
        };
        return jsonResponse(200, payload);
      }

      // GET /exchanges/{id}/budget & PUT /exchanges/{id}/budget (Strict giver-only tracker)
      if (subRoute === 'budget' && (method === 'GET' || method === 'PUT')) {
        if (!callerParticipant) {
          throw new HttpError(403, 'Forbidden: participant membership is required.');
        }

        if (method === 'GET') {
          const existing = await store.getGiverBudget(exchangeId, caller.sub);
          const budget: GiverBudgetEntry = existing ?? {
            exchangeId,
            giverSub: caller.sub,
            giftPrice: 0,
            shippingCost: 0,
            wrappingExtras: 0,
            notes: '',
            updatedAt: nowFn().toISOString(),
          };
          return jsonResponse(200, { budget });
        }

        const body = parseBody<{
          giftPrice?: number;
          shippingCost?: number;
          wrappingExtras?: number;
          notes?: string;
        }>(event.body);

        const giftPrice = Number(body.giftPrice ?? 0);
        const shippingCost = Number(body.shippingCost ?? 0);
        const wrappingExtras = Number(body.wrappingExtras ?? 0);

        if (
          !Number.isFinite(giftPrice) ||
          giftPrice < 0 ||
          !Number.isFinite(shippingCost) ||
          shippingCost < 0 ||
          !Number.isFinite(wrappingExtras) ||
          wrappingExtras < 0
        ) {
          throw new HttpError(400, 'Budget amounts must be non-negative numbers.');
        }

        const entry: GiverBudgetEntry = {
          exchangeId,
          giverSub: caller.sub,
          giftPrice: Math.round(giftPrice * 100) / 100,
          shippingCost: Math.round(shippingCost * 100) / 100,
          wrappingExtras: Math.round(wrappingExtras * 100) / 100,
          notes:
            typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : undefined,
          updatedAt: nowFn().toISOString(),
        };

        await store.upsertGiverBudget(entry);
        return jsonResponse(200, { budget: entry });
      }

      // POST /exchanges/{id}/participants/{sub}/dropout
      const dropoutMatch = subRoute.match(/^participants\/([^/]+)\/dropout$/);
      if (method === 'POST' && dropoutMatch) {
        const targetSub = decodeURIComponent(dropoutMatch[1]);
        if (!isOrganizer && targetSub !== caller.sub) {
          throw new HttpError(
            403,
            'Forbidden: only the organizer or the participant themselves can mark a dropout.'
          );
        }
        if (exchange.status !== 'DRAWN') {
          throw new HttpError(
            409,
            'Blind dropout reassignment only applies after the draw has been run.'
          );
        }

        const [participants, exclusions, allMatches] = await Promise.all([
          store.listParticipants(exchangeId),
          store.listExclusions(exchangeId),
          store.getAllMatchesForDropoutSolver(exchangeId),
        ]);

        const activeSubs = participants
          .filter((p) => p.status === 'ACTIVE')
          .map((p) => p.userSub);

        if (!activeSubs.includes(targetSub)) {
          throw new HttpError(404, 'Active participant not found in this draw.');
        }

        const currentEdges = allMatches.map((m) => ({
          giverSub: m.giverSub,
          receiverSub: m.receiverSub,
        }));
        const versionByGiver = new Map<string, number>(
          allMatches.map((m) => [m.giverSub, m.version ?? 1])
        );

        const resolution = resolveBlindDropout(
          activeSubs,
          currentEdges,
          exclusions,
          targetSub
        );

        if (!resolution.ok) {
          return jsonResponse(422, {
            error: 'Dropout cannot be resolved cleanly under current exclusion rules.',
            diagnostic: resolution.diagnostic,
          });
        }

        const now = nowFn();
        const nowIso = now.toISOString();
        const auditEntry = createAuditEntry(
          'BLIND_DROPOUT_RESOLVED',
          resolution.auditSummary,
          {
            affectedCount: resolution.affectedGiverSubs.length,
            tierUsed: resolution.tier,
          },
          now
        );

        await store.commitBlindDropout({
          exchangeId,
          removedGiverSub: resolution.removedGiverSub,
          updatedAssignments: resolution.updatedAssignments.map((u) => ({
            giverSub: u.giverSub,
            receiverSub: u.receiverSub,
            nextVersion: (versionByGiver.get(u.giverSub) ?? 1) + 1,
          })),
          nowIso,
          auditEntry,
        });

        return jsonResponse(200, {
          resolved: true,
          tierUsed: resolution.tier,
          affectedCount: resolution.affectedGiverSubs.length,
          summary: `Dropout handled silently: ${resolution.affectedGiverSubs.length} Santa(s) reassigned without exposing any matches.`,
          auditEntry,
        });
      }

      // POST /exchanges/{id}/demo-seed
      if (method === 'POST' && subRoute === 'demo-seed') {
        if (!isOrganizer) {
          throw new HttpError(403, 'Only the group organizer can run the demo seeder.');
        }
        if (exchange.status !== 'OPEN') {
          throw new HttpError(409, 'Demo seeding is only allowed before the draw runs.');
        }

        const { participants, exclusions } = buildDemoSeedData(exchange.budgetAmount);
        const auditEntry = createAuditEntry(
          'DEMO_SEEDED',
          `Seeded ${participants.length} cross-city demo participants and ${exclusions.length} exclusion constraints.`,
          undefined,
          nowFn()
        );

        await store.seedDemoParticipants(exchangeId, participants, exclusions, auditEntry);
        return jsonResponse(200, {
          seededParticipants: participants.length,
          seededExclusions: exclusions.length,
          auditEntry,
        });
      }

      throw new HttpError(404, `Route not found: ${method} ${rawPath}`);
    } catch (err) {
      if (err instanceof HttpError) {
        return jsonResponse(err.statusCode, {
          error: err.message,
          ...(err.details ? { details: err.details } : {}),
        });
      }
      console.error('Unhandled Lambda error:', err);
      return jsonResponse(500, { error: 'Internal server error.' });
    }
  };
}

let cachedHandler:
  | ((event: APIGatewayProxyEventV2WithJWTAuthorizer) => Promise<APIGatewayProxyResultV2>)
  | null = null;

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer
): Promise<APIGatewayProxyResultV2> {
  if (!cachedHandler) {
    const tableName = process.env.TABLE_NAME;
    if (!tableName) {
      return jsonResponse(500, { error: 'Server misconfiguration: TABLE_NAME is not set.' });
    }
    cachedHandler = createApiHandler(new DynamoSecretSantaStore(tableName));
  }
  return cachedHandler(event);
}
