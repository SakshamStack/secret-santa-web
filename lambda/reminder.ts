import { randomUUID } from 'crypto';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import type { AuditEntry, Exchange } from '@shared/types';
import { DynamoSecretSantaStore, type SecretSantaStore } from './db';
import { createUnsubscribeToken } from './unsubscribe';

export interface ReminderEvent {
  exchangeId: string;
  reminderType: 'SHIPPING' | 'EXCHANGE_DAY';
  apiBaseUrl?: string;
  appBaseUrl?: string;
}

export interface SesClientLike {
  send(command: SendEmailCommand): Promise<unknown>;
}

let cachedSesClient: SESClient | null = null;

function getDefaultSesClient(): SESClient {
  if (!cachedSesClient) {
    cachedSesClient = new SESClient({
      region: process.env.AWS_REGION || 'us-east-1',
    });
  }
  return cachedSesClient;
}

/**
 * Renders a strictly zero-assignment reminder email.
 * Contains ONLY exchange title, reminder type, deadline/budget, app sign-in link,
 * and a one-click signed unsubscribe link. Never includes giver/giftee names or wishlists.
 */
export function renderZeroAssignmentReminderEmail(params: {
  exchange: Exchange;
  reminderType: 'SHIPPING' | 'EXCHANGE_DAY';
  appBaseUrl: string;
  unsubscribeUrl: string;
}): { subject: string; text: string; html: string } {
  const { exchange, reminderType, appBaseUrl, unsubscribeUrl } = params;
  const isShipping = reminderType === 'SHIPPING';

  const subject = isShipping
    ? `[Secret Santa, Sorted] Shipping reminder for "${exchange.name}"`
    : `[Secret Santa, Sorted] Today is Exchange Day for "${exchange.name}"!`;

  const headline = isShipping ? 'Friendly Shipping Reminder' : 'Happy Exchange Day!';

  const bodyCopy = isShipping
    ? `Your Secret Santa gift exchange "${exchange.name}" ships soon (target date: ${exchange.deadline}). Sign in privately to view your assigned recipient's shipping address and wishlist.`
    : `Today (${exchange.deadline}) is Exchange Day for "${exchange.name}"! Sign in to review your exchange details or gift tracker.`;

  const signInUrl = `${appBaseUrl.replace(/\/+$/, '')}/exchange?id=${encodeURIComponent(
    exchange.exchangeId
  )}`;

  const text = [
    headline,
    '',
    bodyCopy,
    `Budget cap: ${exchange.budgetAmount} ${exchange.currency}`,
    '',
    `Sign in to Secret Santa, Sorted: ${signInUrl}`,
    '',
    `Unsubscribe from reminders for this exchange: ${unsubscribeUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#0B1530;color:#FFFFFF;border-radius:16px;">
      <p style="color:#F5C451;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;margin:0 0 8px;">Secret Santa, Sorted</p>
      <h1 style="font-size:22px;margin:0 0 12px;">${headline}</h1>
      <p style="color:#E2E8F0;font-size:14px;line-height:1.6;margin:0 0 16px;">${bodyCopy}</p>
      <p style="color:#F5C451;font-size:13px;font-weight:600;margin:0 0 20px;">Budget cap: ${exchange.budgetAmount} ${exchange.currency}</p>
      <a href="${signInUrl}" style="display:inline-block;background:#F5C451;color:#0B1530;font-weight:700;font-size:14px;text-decoration:none;padding:12px 20px;border-radius:10px;">Open Exchange Privately</a>
      <hr style="border:none;border-top:1px solid rgba(255,255,255,0.15);margin:24px 0 16px;" />
      <p style="color:#94A3B8;font-size:12px;margin:0;">
        For zero-knowledge privacy, this email never contains match pairings.<br />
        <a href="${unsubscribeUrl}" style="color:#F5C451;">Unsubscribe from email reminders</a>
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}

export function createReminderHandler(
  store: SecretSantaStore,
  sesClient: SesClientLike = getDefaultSesClient()
) {
  return async function handleReminderEvent(event: ReminderEvent): Promise<{
    ok: boolean;
    sentCount: number;
    skippedCount: number;
    sandboxNotice?: string;
  }> {
    const exchange = await store.getExchange(event.exchangeId);
    if (!exchange) {
      return { ok: false, sentCount: 0, skippedCount: 0 };
    }

    const fromEmail = process.env.SES_FROM_EMAIL || '';
    const appBaseUrl =
      event.appBaseUrl || process.env.APP_BASE_URL || 'https://secretsantasorted.local';
    const apiBaseUrl = event.apiBaseUrl || process.env.API_BASE_URL || '';

    if (!fromEmail) {
      const entry: AuditEntry = {
        auditId: randomUUID(),
        eventType: 'REMINDER_SKIPPED_NO_SENDER',
        summary: `Scheduled ${event.reminderType} reminder skipped: SES_FROM_EMAIL is not configured.`,
        createdAt: new Date().toISOString(),
      };
      await store.appendAuditEntry(exchange.exchangeId, entry);
      return {
        ok: true,
        sentCount: 0,
        skippedCount: 0,
        sandboxNotice: entry.summary,
      };
    }

    const participants = await store.listParticipants(exchange.exchangeId);
    let sentCount = 0;
    let skippedCount = 0;
    let sandboxNotice: string | undefined;

    for (const participant of participants) {
      if (
        participant.status !== 'ACTIVE' ||
        participant.emailOptOut ||
        participant.isDemoSeed ||
        !participant.email ||
        !participant.email.includes('@')
      ) {
        skippedCount++;
        continue;
      }

      const token = createUnsubscribeToken(exchange.exchangeId, participant.userSub);
      const unsubscribeUrl = apiBaseUrl
        ? `${apiBaseUrl.replace(/\/+$/, '')}/unsubscribe?token=${encodeURIComponent(token)}`
        : `${appBaseUrl.replace(/\/+$/, '')}/unsubscribe?token=${encodeURIComponent(token)}`;

      const emailContent = renderZeroAssignmentReminderEmail({
        exchange,
        reminderType: event.reminderType,
        appBaseUrl,
        unsubscribeUrl,
      });

      try {
        await sesClient.send(
          new SendEmailCommand({
            Source: fromEmail,
            Destination: { ToAddresses: [participant.email] },
            Message: {
              Subject: { Data: emailContent.subject, Charset: 'UTF-8' },
              Body: {
                Text: { Data: emailContent.text, Charset: 'UTF-8' },
                Html: { Data: emailContent.html, Charset: 'UTF-8' },
              },
            },
          })
        );
        sentCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'SES send failed';
        const code = err instanceof Error ? err.name : 'SESError';
        skippedCount++;
        sandboxNotice = `SES sandbox/unverified identity (${code}): ${msg}`;
      }
    }

    const audit: AuditEntry = {
      auditId: randomUUID(),
      eventType: sandboxNotice ? 'REMINDER_SES_SANDBOX_NOTICE' : 'REMINDER_DISPATCHED',
      summary: sandboxNotice
        ? `${event.reminderType} reminder completed with SES sandbox notice (${sentCount} sent, ${skippedCount} skipped) — zero pairings exposed.`
        : `${event.reminderType} reminder sent to ${sentCount} participant(s) (${skippedCount} skipped/opted-out) — zero pairings exposed.`,
      affectedCount: sentCount,
      createdAt: new Date().toISOString(),
    };
    await store.appendAuditEntry(exchange.exchangeId, audit);

    return { ok: true, sentCount, skippedCount, sandboxNotice };
  };
}

let cachedHandler: ((event: ReminderEvent) => Promise<unknown>) | null = null;

export async function handler(event: ReminderEvent): Promise<unknown> {
  if (!cachedHandler) {
    const tableName = process.env.TABLE_NAME;
    if (!tableName) {
      throw new Error('TABLE_NAME is not configured.');
    }
    cachedHandler = createReminderHandler(new DynamoSecretSantaStore(tableName));
  }
  return cachedHandler(event);
}
