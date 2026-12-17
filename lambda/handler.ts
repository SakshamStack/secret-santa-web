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
  MyMatchResponse,
  ParticipantProfile,
  ParticipantPublic,
  WishlistItem,
} from '@shared/types';
import { HttpError, requireAuthenticatedCaller } from './auth';
import { DynamoSecretSantaStore, type SecretSantaStore } from './db';
import { buildDemoSeedData } from './seeder';

const VALID_CURRENCIES: ReadonlySet<string> = new Set([
  'USD',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'INR',
  'JPY',
]);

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

function sanitizeWishlist(
  items: unknown,
  budgetAmount: number
): WishlistItem[] {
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
    if (item.estimatedPrice !== undefined && item.estimatedPrice !== null && item.estimatedPrice !== '') {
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
        throw new HttpError(400, `Wishlist URL for "${title}" must start with http:// or https://`);
      }
      url = trimmed;
    }

    return {
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : randomUUID(),
      title: title.slice(0, 140),
      url,
      estimatedPrice,
      notes: typeof item.notes === 'string' && item.notes.trim() ? item.notes.trim().slice(0, 300) : undefined,
    };
  });
}

function createAuditEntry(
  eventType: string,
  summary: string,
  extra?: { affectedCount?: number; tierUsed?: number }
): AuditEntry {
  return {
    auditId: randomUUID(),
    eventType,
    summary,
    affectedCount: extra?.affectedCount,
    tierUsed: extra?.tierUsed,
    createdAt: new Date().toISOString(),
  };
}

export function createApiHandler(store: SecretSantaStore) {
  return async function handleEvent(
    event: APIGatewayProxyEventV2WithJWTAuthorizer
  ): Promise<APIGatewayProxyResultV2> {
    try {
      const method = event.requestContext?.http?.method?.toUpperCase() ?? 'GET';
      const rawPath = event.rawPath ?? '/';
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

        const now = new Date().toISOString();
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
          createdAt: now,
        };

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
        };

        const audit = createAuditEntry(
          'EXCHANGE_CREATED',
          `Exchange "${exchange.name}" created. Invite code generated.`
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

        const joinCode = typeof body.joinCode === 'string' ? body.joinCode.trim().toUpperCase() : '';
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
        };

        await store.upsertParticipant(exchange.exchangeId, profile);
        await store.appendAuditEntry(
          exchange.exchangeId,
          createAuditEntry('PARTICIPANT_JOINED', 'A new friend joined the exchange.')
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
        };

        await store.upsertParticipant(exchangeId, updated);
        return jsonResponse(200, { me: updated });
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

        const now = new Date().toISOString();
        const audit = createAuditEntry(
          'DRAW_COMMITTED',
          `Draw Verified & Committed for ${activeSubs.length} participants — Zero Assignments Exposed.`,
          { affectedCount: activeSubs.length }
        );

        await store.commitInitialDraw(exchangeId, now, solveResult.assignments, audit);

        // STRICT ZERO-KNOWLEDGE: Never return assignments in the draw response!
        return jsonResponse(200, {
          status: 'DRAWN',
          drawnAt: now,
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

        // STRICT ZERO-KNOWLEDGE: Query ONLY MATCH#<caller.sub> using JWT-verified sub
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

        const nowIso = new Date().toISOString();
        const auditEntry = createAuditEntry(
          'BLIND_DROPOUT_RESOLVED',
          resolution.auditSummary,
          {
            affectedCount: resolution.affectedGiverSubs.length,
            tierUsed: resolution.tier,
          }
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

        // STRICT ZERO-KNOWLEDGE: Return ONLY anonymized summary; never return affectedGiverSubs or edges!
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
          `Seeded ${participants.length} cross-city demo participants and ${exclusions.length} exclusion constraints.`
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
