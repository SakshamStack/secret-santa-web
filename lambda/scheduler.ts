import {
  CreateScheduleCommand,
  SchedulerClient,
  UpdateScheduleCommand,
} from '@aws-sdk/client-scheduler';
import type { Exchange } from '@shared/types';

export interface SchedulerClientLike {
  send(command: CreateScheduleCommand | UpdateScheduleCommand): Promise<unknown>;
}

let cachedSchedulerClient: SchedulerClient | null = null;

function getDefaultSchedulerClient(): SchedulerClient {
  if (!cachedSchedulerClient) {
    cachedSchedulerClient = new SchedulerClient({
      region: process.env.AWS_REGION || 'us-east-1',
    });
  }
  return cachedSchedulerClient;
}

function formatAtExpression(date: Date): string {
  return `at(${date.toISOString().slice(0, 19)})`;
}

export interface ScheduleSyncResult {
  shippingScheduleName?: string;
  shippingReminderAt?: string;
  exchangeDayScheduleName?: string;
  exchangeDayReminderAt?: string;
  warnings: string[];
}

async function upsertOneTimeSchedule(
  client: SchedulerClientLike,
  params: {
    name: string;
    runAt: Date;
    targetArn: string;
    roleArn: string;
    payload: {
      exchangeId: string;
      reminderType: 'SHIPPING' | 'EXCHANGE_DAY';
      apiBaseUrl?: string;
      appBaseUrl?: string;
    };
  }
): Promise<void> {
  const input = {
    Name: params.name,
    GroupName: 'default',
    ScheduleExpression: formatAtExpression(params.runAt),
    ScheduleExpressionTimezone: 'UTC',
    FlexibleTimeWindow: { Mode: 'OFF' as const },
    ActionAfterCompletion: 'DELETE' as const,
    Target: {
      Arn: params.targetArn,
      RoleArn: params.roleArn,
      Input: JSON.stringify(params.payload),
    },
  };

  try {
    await client.send(new CreateScheduleCommand(input));
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'ConflictException') {
      await client.send(new UpdateScheduleCommand(input));
    } else {
      throw err;
    }
  }
}

/**
 * Schedules one-time Shipping and Exchange-Day reminder jobs via Amazon EventBridge Scheduler.
 * Fails gracefully when scheduler env vars are absent (e.g. unit tests / local dev).
 */
export async function syncExchangeReminderSchedules(
  exchange: Exchange,
  options: {
    daysBeforeShipping?: number;
    apiBaseUrl?: string;
    appBaseUrl?: string;
    client?: SchedulerClientLike;
  } = {}
): Promise<ScheduleSyncResult> {
  const daysBeforeShipping = options.daysBeforeShipping ?? 5;
  const client = options.client ?? getDefaultSchedulerClient();
  const warnings: string[] = [];
  const targetArn = process.env.REMINDER_LAMBDA_ARN;
  const roleArn = process.env.SCHEDULER_ROLE_ARN;

  const deadlineDate = new Date(`${exchange.deadline}T09:00:00Z`);
  if (Number.isNaN(deadlineDate.getTime())) {
    return { warnings: ['Invalid exchange deadline date; skipped reminder scheduling.'] };
  }

  const shippingDate = new Date(deadlineDate.getTime() - daysBeforeShipping * 86_400_000);
  const nowPlusBuffer = Date.now() + 90_000;

  const shippingName = `sss-ship-${exchange.exchangeId.slice(0, 20)}`;
  const dayName = `sss-day-${exchange.exchangeId.slice(0, 20)}`;

  const result: ScheduleSyncResult = {
    shippingReminderAt: shippingDate.toISOString(),
    exchangeDayReminderAt: deadlineDate.toISOString(),
    warnings,
  };

  if (!targetArn || !roleArn) {
    warnings.push('EventBridge Scheduler ARNs not configured; dates recorded only.');
    return result;
  }

  if (shippingDate.getTime() > nowPlusBuffer) {
    try {
      await upsertOneTimeSchedule(client, {
        name: shippingName,
        runAt: shippingDate,
        targetArn,
        roleArn,
        payload: {
          exchangeId: exchange.exchangeId,
          reminderType: 'SHIPPING',
          apiBaseUrl: options.apiBaseUrl,
          appBaseUrl: options.appBaseUrl,
        },
      });
      result.shippingScheduleName = shippingName;
    } catch (err) {
      warnings.push(
        `Shipping schedule error: ${err instanceof Error ? err.message : 'unknown'}`
      );
    }
  }

  if (deadlineDate.getTime() > nowPlusBuffer) {
    try {
      await upsertOneTimeSchedule(client, {
        name: dayName,
        runAt: deadlineDate,
        targetArn,
        roleArn,
        payload: {
          exchangeId: exchange.exchangeId,
          reminderType: 'EXCHANGE_DAY',
          apiBaseUrl: options.apiBaseUrl,
          appBaseUrl: options.appBaseUrl,
        },
      });
      result.exchangeDayScheduleName = dayName;
    } catch (err) {
      warnings.push(
        `Exchange-day schedule error: ${err instanceof Error ? err.message : 'unknown'}`
      );
    }
  }

  return result;
}
