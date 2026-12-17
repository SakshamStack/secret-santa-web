import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ConverseCommandInput,
} from '@aws-sdk/client-bedrock-runtime';
import type { CurrencyCode, GiftIdea, WishlistItem } from '@shared/types';

export interface SanitizedGiftIdeasInput {
  budgetAmount: number;
  currency: CurrencyCode;
  wishlist: WishlistItem[];
  allergiesNotes?: string;
}

export type BedrockIdeasResult =
  | { ok: true; ideas: GiftIdea[]; promptInput: ConverseCommandInput }
  | {
      ok: false;
      reason: string;
      fallbackIdeas: GiftIdea[];
      promptInput: ConverseCommandInput;
    };

export interface BedrockClientLike {
  send(command: ConverseCommand): Promise<{
    output?: {
      message?: {
        content?: Array<{ text?: string }>;
      };
    };
  }>;
}

let cachedBedrockClient: BedrockRuntimeClient | null = null;

function getDefaultBedrockClient(): BedrockRuntimeClient {
  if (!cachedBedrockClient) {
    cachedBedrockClient = new BedrockRuntimeClient({
      region: process.env.AWS_REGION || 'us-east-1',
      maxAttempts: 3,
      retryMode: 'adaptive',
    });
  }
  return cachedBedrockClient;
}

/**
 * Builds a strict zero-PII prompt containing ONLY wishlist item titles/notes/prices,
 * sanitized allergy/preference notes, and exchange budget/currency.
 * Never includes giver identity, giftee name/email/address/city, or assignment data.
 */
export function buildZeroPiiConverseInput(
  input: SanitizedGiftIdeasInput,
  modelId: string
): ConverseCommandInput {
  const sanitizedItems = input.wishlist.slice(0, 15).map((item) => ({
    title: item.title.slice(0, 120),
    ...(item.estimatedPrice !== undefined ? { approxPrice: item.estimatedPrice } : {}),
    ...(item.notes ? { notes: item.notes.slice(0, 200) } : {}),
    ...(item.isTopWish ? { topWish: true } : {}),
  }));

  const userPayload = {
    budgetCap: `${input.budgetAmount} ${input.currency}`,
    preferencesOrAllergies: input.allergiesNotes?.slice(0, 250) || 'None specified',
    wishlistItems: sanitizedItems,
  };

  return {
    modelId,
    system: [
      {
        text:
          'You are a thoughtful holiday gift assistant. Suggest exactly 5 concise, creative gift ideas within the given budget. Respond ONLY with a valid JSON array of 5 objects, each with keys "title", "estimatedPrice", and "rationale" (1 short sentence). Do not include markdown fences or extra commentary.',
      },
    ],
    messages: [
      {
        role: 'user',
        content: [
          {
            text: `Suggest 5 Secret Santa gift ideas within budget based on this anonymous wishlist:\n${JSON.stringify(
              userPayload
            )}`,
          },
        ],
      },
    ],
    inferenceConfig: {
      maxTokens: 512,
      temperature: 0.7,
    },
  };
}

function parseIdeasFromModelText(rawText: string): GiftIdea[] | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    if (!Array.isArray(parsed)) return null;

    const ideas: GiftIdea[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const estimatedPrice =
        typeof rec.estimatedPrice === 'string'
          ? rec.estimatedPrice.trim()
          : typeof rec.estimatedPrice === 'number'
            ? String(rec.estimatedPrice)
            : '';
      const rationale = typeof rec.rationale === 'string' ? rec.rationale.trim() : '';
      if (title && rationale) {
        ideas.push({
          title: title.slice(0, 120),
          estimatedPrice: estimatedPrice.slice(0, 40) || 'Within budget',
          rationale: rationale.slice(0, 220),
        });
      }
      if (ideas.length === 5) break;
    }
    return ideas.length > 0 ? ideas : null;
  } catch {
    return null;
  }
}

function buildFallbackIdeas(budgetAmount: number, currency: CurrencyCode): GiftIdea[] {
  const half = Math.max(5, Math.round(budgetAmount * 0.6));
  return [
    {
      title: 'Artisanal Local Coffee or Loose-Leaf Tea Box',
      estimatedPrice: `~${half} ${currency}`,
      rationale: 'A cozy consumable treat easy to ship cross-country within budget.',
    },
    {
      title: 'Insulated Travel Tumbler or Ceramic Mug',
      estimatedPrice: `~${half} ${currency}`,
      rationale: 'Practical daily favorite that pairs cleanly with winter beverages.',
    },
    {
      title: 'Compact Card or Tabletop Party Game',
      estimatedPrice: `~${Math.max(5, Math.round(budgetAmount * 0.5))} ${currency}`,
      rationale: 'Lightweight to ship and fun for holiday gatherings.',
    },
  ];
}

export async function generateGiftIdeasWithBedrock(
  input: SanitizedGiftIdeasInput,
  client: BedrockClientLike = getDefaultBedrockClient(),
  modelId: string = process.env.BEDROCK_MODEL_ID || 'us.amazon.nova-micro-v1:0'
): Promise<BedrockIdeasResult> {
  const promptInput = buildZeroPiiConverseInput(input, modelId);

  try {
    const response = await client.send(new ConverseCommand(promptInput));
    const textBlock = response.output?.message?.content?.find((b) => typeof b.text === 'string');
    const ideas = textBlock?.text ? parseIdeasFromModelText(textBlock.text) : null;

    if (!ideas) {
      return {
        ok: false,
        reason: 'Model output could not be parsed cleanly; showing curated fallback ideas.',
        fallbackIdeas: buildFallbackIdeas(input.budgetAmount, input.currency),
        promptInput,
      };
    }

    return { ok: true, ideas, promptInput };
  } catch (err) {
    const name = err instanceof Error ? err.name : 'BedrockError';
    return {
      ok: false,
      reason: `Bedrock AI helper is temporarily unavailable (${name}). Showing curated ideas instead.`,
      fallbackIdeas: buildFallbackIdeas(input.budgetAmount, input.currency),
      promptInput,
    };
  }
}
