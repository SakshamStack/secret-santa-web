import { fetchAuthSession } from 'aws-amplify/auth';
import type {
  AuditEntry,
  CurrencyCode,
  Exchange,
  ExclusionRule,
  FeasibilityResult,
  GiftIdeasResponse,
  GiverBudgetEntry,
  MyMatchResponse,
  ParticipantProfile,
  ParticipantPublic,
  WishlistItem,
} from '@shared/types';

function getApiBaseUrl(): string {
  const fromWindow =
    typeof window !== 'undefined'
      ? (window as unknown as { __SSS_API_URL__?: string }).__SSS_API_URL__
      : undefined;
  const base = fromWindow || process.env.NEXT_PUBLIC_API_URL || '';
  if (!base) {
    throw new Error('API endpoint is not configured.');
  }
  return base.replace(/\/+$/, '');
}

async function getBearerToken(): Promise<string> {
  const session = await fetchAuthSession();
  const token =
    session.tokens?.idToken?.toString() ?? session.tokens?.accessToken?.toString();
  if (!token) {
    throw new Error('Not authenticated. Please sign in.');
  }
  return token;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new Error(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`
    ) as Error & {
      statusCode?: number;
      diagnostic?: FeasibilityResult;
      resetAtUtc?: string;
    };
    err.statusCode = res.status;
    if (data.diagnostic) {
      err.diagnostic = data.diagnostic as FeasibilityResult;
    }
    if (typeof data.resetAtUtc === 'string') {
      err.resetAtUtc = data.resetAtUtc;
    }
    throw err;
  }

  return data as T;
}

export interface ExchangeOverviewResponse {
  exchange: Exchange;
  isOrganizer: boolean;
  me: ParticipantProfile | null;
  participants: ParticipantPublic[];
  exclusions: ExclusionRule[];
  auditLog: AuditEntry[];
}

export const api = {
  listExchanges: () => apiRequest<{ exchanges: Exchange[] }>('/exchanges'),

  createExchange: (payload: {
    name: string;
    budgetAmount: number;
    currency: CurrencyCode;
    deadline: string;
    themeNotes?: string;
    displayName?: string;
    city?: string;
    shippingAddress?: string;
    shippingReminderDaysBefore?: number;
  }) =>
    apiRequest<{ exchange: Exchange }>('/exchanges', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  joinExchange: (payload: {
    joinCode: string;
    displayName?: string;
    city?: string;
    shippingAddress?: string;
  }) =>
    apiRequest<{ exchange: Exchange; alreadyJoined: boolean }>('/exchanges/join', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getExchange: (exchangeId: string) =>
    apiRequest<ExchangeOverviewResponse>(`/exchanges/${encodeURIComponent(exchangeId)}`),

  updateMyProfile: (
    exchangeId: string,
    payload: {
      displayName?: string;
      city?: string;
      shippingAddress?: string;
      allergiesNotes?: string;
      wishlist?: WishlistItem[];
      emailOptOut?: boolean;
    }
  ) =>
    apiRequest<{ me: ParticipantProfile }>(
      `/exchanges/${encodeURIComponent(exchangeId)}/me`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  updateSchedules: (exchangeId: string, shippingReminderDaysBefore: number) =>
    apiRequest<{
      shippingReminderDaysBefore: number;
      shippingReminderAt?: string;
      exchangeDayReminderAt?: string;
      warnings: string[];
    }>(`/exchanges/${encodeURIComponent(exchangeId)}/schedules`, {
      method: 'PUT',
      body: JSON.stringify({ shippingReminderDaysBefore }),
    }),

  addExclusion: (
    exchangeId: string,
    payload: { giverSub: string; receiverSub: string; ruleType: 'SYMMETRIC' | 'DIRECTED' }
  ) =>
    apiRequest<{ rules: ExclusionRule[] }>(
      `/exchanges/${encodeURIComponent(exchangeId)}/exclusions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  removeExclusion: (
    exchangeId: string,
    payload: { giverSub: string; receiverSub: string; symmetric?: boolean }
  ) =>
    apiRequest<{ deleted: boolean }>(
      `/exchanges/${encodeURIComponent(exchangeId)}/exclusions`,
      {
        method: 'DELETE',
        body: JSON.stringify(payload),
      }
    ),

  checkFeasibility: (exchangeId: string) =>
    apiRequest<{ feasibility: FeasibilityResult }>(
      `/exchanges/${encodeURIComponent(exchangeId)}/feasibility`
    ),

  runDraw: (exchangeId: string) =>
    apiRequest<{
      status: 'DRAWN';
      drawnAt: string;
      participantCount: number;
      auditEntry: AuditEntry;
    }>(`/exchanges/${encodeURIComponent(exchangeId)}/draw`, {
      method: 'POST',
    }),

  getMyMatch: (exchangeId: string) =>
    apiRequest<MyMatchResponse>(
      `/exchanges/${encodeURIComponent(exchangeId)}/my-match`
    ),

  getGiftIdeas: (exchangeId: string) =>
    apiRequest<GiftIdeasResponse>(
      `/exchanges/${encodeURIComponent(exchangeId)}/gift-ideas`,
      { method: 'POST' }
    ),

  getMyBudget: (exchangeId: string) =>
    apiRequest<{ budget: GiverBudgetEntry }>(
      `/exchanges/${encodeURIComponent(exchangeId)}/budget`
    ),

  saveMyBudget: (
    exchangeId: string,
    payload: {
      giftPrice: number;
      shippingCost: number;
      wrappingExtras: number;
      notes?: string;
    }
  ) =>
    apiRequest<{ budget: GiverBudgetEntry }>(
      `/exchanges/${encodeURIComponent(exchangeId)}/budget`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  markDropout: (exchangeId: string, targetSub: string) =>
    apiRequest<{
      resolved: boolean;
      tierUsed: 1 | 2 | 3;
      affectedCount: number;
      summary: string;
      auditEntry: AuditEntry;
    }>(
      `/exchanges/${encodeURIComponent(exchangeId)}/participants/${encodeURIComponent(
        targetSub
      )}/dropout`,
      { method: 'POST' }
    ),

  seedDemo: (exchangeId: string) =>
    apiRequest<{
      seededParticipants: number;
      seededExclusions: number;
      auditEntry: AuditEntry;
    }>(`/exchanges/${encodeURIComponent(exchangeId)}/demo-seed`, {
      method: 'POST',
    }),
};
