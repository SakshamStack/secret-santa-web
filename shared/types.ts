export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' | 'INR' | 'JPY';

export type ExchangeStatus = 'OPEN' | 'DRAWN';

export type ParticipantStatus = 'ACTIVE' | 'DROPPED_OUT';

export type ExclusionRuleType = 'SYMMETRIC' | 'DIRECTED';

export interface WishlistItem {
  id: string;
  title: string;
  url?: string;
  estimatedPrice?: number;
  notes?: string;
  isTopWish?: boolean;
}

export interface Exchange {
  exchangeId: string;
  name: string;
  organizerSub: string;
  joinCode: string;
  budgetAmount: number;
  currency: CurrencyCode;
  deadline: string;
  themeNotes?: string;
  status: ExchangeStatus;
  createdAt: string;
  drawnAt?: string;
  shippingReminderDaysBefore?: number;
  shippingReminderAt?: string;
  exchangeDayReminderAt?: string;
  shippingScheduleName?: string;
  exchangeDayScheduleName?: string;
  remindersEnabled?: boolean;
}

export interface ParticipantPublic {
  userSub: string;
  displayName: string;
  city: string;
  status: ParticipantStatus;
  isOrganizer: boolean;
  wishlistCount: number;
  hasAddress: boolean;
  matchVersion?: number;
  matchUpdatedAt?: string;
  isDemoSeed?: boolean;
}

export interface ParticipantProfile extends ParticipantPublic {
  email: string;
  shippingAddress: string;
  wishlist: WishlistItem[];
  allergiesNotes?: string;
  emailOptOut?: boolean;
}

export interface ExclusionRule {
  ruleId: string;
  giverSub: string;
  receiverSub: string;
  ruleType: ExclusionRuleType;
  pairGroupId?: string;
}

export interface MatchRecord {
  giverSub: string;
  receiverSub: string;
  assignedAt: string;
  version: number;
  updateReason?: string;
}

export interface MyMatchResponse {
  assigned: boolean;
  exchangeStatus: ExchangeStatus;
  version?: number;
  matchUpdatedAt?: string;
  updateReason?: string;
  recipient?: {
    displayName: string;
    city: string;
    shippingAddress: string;
    wishlist: WishlistItem[];
    allergiesNotes?: string;
  };
}

export interface GiftIdea {
  title: string;
  estimatedPrice: string;
  rationale: string;
}

export interface GiftIdeasResponse {
  ideas: GiftIdea[];
  remainingToday: number;
  dailyLimit: number;
  resetAtUtc: string;
  fallbackUsed?: boolean;
  notice?: string;
}

export interface GiverBudgetEntry {
  exchangeId: string;
  giverSub: string;
  giftPrice: number;
  shippingCost: number;
  wrappingExtras: number;
  notes?: string;
  updatedAt: string;
}

export interface AuditEntry {
  auditId: string;
  eventType: string;
  summary: string;
  affectedCount?: number;
  tierUsed?: number;
  createdAt: string;
}

export interface FeasibilityResult {
  feasible: boolean;
  participantCount: number;
  reason?: string;
  bottleneckGivers?: string[];
  restrictedReceivers?: string[];
  zeroOutDegree?: string[];
  zeroInDegree?: string[];
}

export interface AssignmentEdge {
  giverSub: string;
  receiverSub: string;
}

export type DrawSolveResult =
  | {
      ok: true;
      assignments: AssignmentEdge[];
    }
  | {
      ok: false;
      diagnostic: FeasibilityResult;
    };

export type DropoutResolution =
  | {
      ok: true;
      tier: 1 | 2 | 3;
      updatedAssignments: AssignmentEdge[];
      affectedGiverSubs: string[];
      removedGiverSub: string;
      auditSummary: string;
    }
  | {
      ok: false;
      diagnostic: FeasibilityResult;
    };
