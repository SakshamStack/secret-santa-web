import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import type {
  AssignmentEdge,
  AuditEntry,
  Exchange,
  ExclusionRule,
  GiverBudgetEntry,
  MatchRecord,
  ParticipantProfile,
} from '@shared/types';

export interface SecretSantaStore {
  createExchangeWithOrganizer(
    exchange: Exchange,
    organizerParticipant: ParticipantProfile,
    auditEntry: AuditEntry
  ): Promise<void>;
  listExchangesForUser(userSub: string): Promise<Exchange[]>;
  getExchange(exchangeId: string): Promise<Exchange | null>;
  getExchangeByJoinCode(joinCode: string): Promise<Exchange | null>;
  updateExchangeMetadata(
    exchangeId: string,
    updates: Partial<
      Pick<
        Exchange,
        | 'shippingReminderDaysBefore'
        | 'shippingReminderAt'
        | 'exchangeDayReminderAt'
        | 'shippingScheduleName'
        | 'exchangeDayScheduleName'
        | 'remindersEnabled'
      >
    >
  ): Promise<void>;
  getParticipant(exchangeId: string, userSub: string): Promise<ParticipantProfile | null>;
  upsertParticipant(exchangeId: string, participant: ParticipantProfile): Promise<void>;
  setParticipantEmailOptOut(
    exchangeId: string,
    userSub: string,
    optOut: boolean
  ): Promise<void>;
  listParticipants(exchangeId: string): Promise<ParticipantProfile[]>;
  listExclusions(exchangeId: string): Promise<ExclusionRule[]>;
  putExclusionRules(exchangeId: string, rules: ExclusionRule[]): Promise<void>;
  deleteExclusionRule(exchangeId: string, giverSub: string, receiverSub: string): Promise<void>;
  listAuditLog(exchangeId: string): Promise<AuditEntry[]>;
  appendAuditEntry(exchangeId: string, entry: AuditEntry): Promise<void>;
  commitInitialDraw(
    exchangeId: string,
    drawnAt: string,
    assignments: AssignmentEdge[],
    auditEntry: AuditEntry
  ): Promise<void>;
  getMyMatchOnly(exchangeId: string, callerSub: string): Promise<MatchRecord | null>;
  /**
   * Internal-only server read used exclusively by the blind dropout solver inside Lambda.
   * Never exposed through any API response.
   */
  getAllMatchesForDropoutSolver(exchangeId: string): Promise<MatchRecord[]>;
  commitBlindDropout(params: {
    exchangeId: string;
    removedGiverSub: string;
    updatedAssignments: Array<{ giverSub: string; receiverSub: string; nextVersion: number }>;
    nowIso: string;
    auditEntry: AuditEntry;
  }): Promise<void>;
  seedDemoParticipants(
    exchangeId: string,
    participants: ParticipantProfile[],
    exclusions: ExclusionRule[],
    auditEntry: AuditEntry
  ): Promise<void>;
  /**
   * Atomically increments the per-user UTC-day Bedrock counter if < limit.
   * Sets a 48h DynamoDB TTL on the rate-limit item.
   */
  consumeBedrockQuota(
    userSub: string,
    utcDate: string,
    limit: number,
    ttlEpochSeconds: number
  ): Promise<{ allowed: boolean; count: number }>;
  refundBedrockQuota(userSub: string, utcDate: string): Promise<void>;
  getGiverBudget(exchangeId: string, giverSub: string): Promise<GiverBudgetEntry | null>;
  upsertGiverBudget(entry: GiverBudgetEntry): Promise<void>;
}

const pkExchange = (exchangeId: string) => `EXCHANGE#${exchangeId}`;
const skParticipant = (userSub: string) => `PARTICIPANT#${userSub}`;
const skExclusion = (giverSub: string, receiverSub: string) =>
  `EXCLUSION#${giverSub}#${receiverSub}`;
const skMatch = (giverSub: string) => `MATCH#${giverSub}`;
const skAudit = (createdAt: string, auditId: string) => `AUDIT#${createdAt}#${auditId}`;
const skBudget = (giverSub: string) => `BUDGET#${giverSub}`;
const pkRateLimit = (userSub: string, utcDate: string) =>
  `RATELIMIT#${userSub}#${utcDate}`;

export class DynamoSecretSantaStore implements SecretSantaStore {
  private readonly docClient: DynamoDBDocumentClient;
  private readonly tableName: string;

  constructor(tableName: string, docClient?: DynamoDBDocumentClient) {
    this.tableName = tableName;
    this.docClient =
      docClient ??
      DynamoDBDocumentClient.from(new DynamoDBClient({}), {
        marshallOptions: { removeUndefinedValues: true },
      });
  }

  async createExchangeWithOrganizer(
    exchange: Exchange,
    organizerParticipant: ParticipantProfile,
    auditEntry: AuditEntry
  ): Promise<void> {
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: pkExchange(exchange.exchangeId),
                SK: 'META',
                GSI1PK: `JOINCODE#${exchange.joinCode}`,
                GSI1SK: 'META',
                entityType: 'EXCHANGE',
                ...exchange,
              },
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: pkExchange(exchange.exchangeId),
                SK: skParticipant(organizerParticipant.userSub),
                GSI1PK: `USER#${organizerParticipant.userSub}`,
                GSI1SK: pkExchange(exchange.exchangeId),
                entityType: 'PARTICIPANT',
                ...organizerParticipant,
              },
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: pkExchange(exchange.exchangeId),
                SK: skAudit(auditEntry.createdAt, auditEntry.auditId),
                entityType: 'AUDIT',
                ...auditEntry,
              },
            },
          },
        ],
      })
    );
  }

  async listExchangesForUser(userSub: string): Promise<Exchange[]> {
    const queryRes = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `USER#${userSub}`,
          ':prefix': 'EXCHANGE#',
        },
      })
    );

    const exchangeIds = (queryRes.Items ?? []).map((item) =>
      String(item.GSI1SK).replace(/^EXCHANGE#/, '')
    );

    const exchanges = await Promise.all(exchangeIds.map((id) => this.getExchange(id)));
    return exchanges
      .filter((ex): ex is Exchange => ex !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getExchange(exchangeId: string): Promise<Exchange | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: pkExchange(exchangeId), SK: 'META' },
      })
    );
    return (res.Item as Exchange | undefined) ?? null;
  }

  async getExchangeByJoinCode(joinCode: string): Promise<Exchange | null> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk AND GSI1SK = :sk',
        ExpressionAttributeValues: {
          ':pk': `JOINCODE#${joinCode.toUpperCase()}`,
          ':sk': 'META',
        },
        Limit: 1,
      })
    );
    const hit = res.Items?.[0];
    if (!hit) return null;
    return hit as Exchange;
  }

  async updateExchangeMetadata(
    exchangeId: string,
    updates: Partial<
      Pick<
        Exchange,
        | 'shippingReminderDaysBefore'
        | 'shippingReminderAt'
        | 'exchangeDayReminderAt'
        | 'shippingScheduleName'
        | 'exchangeDayScheduleName'
        | 'remindersEnabled'
      >
    >
  ): Promise<void> {
    const entries = Object.entries(updates).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return;

    const exprParts: string[] = [];
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};

    entries.forEach(([key, val], idx) => {
      names[`#k${idx}`] = key;
      values[`:v${idx}`] = val;
      exprParts.push(`#k${idx} = :v${idx}`);
    });

    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: pkExchange(exchangeId), SK: 'META' },
        UpdateExpression: `SET ${exprParts.join(', ')}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
      })
    );
  }

  async getParticipant(
    exchangeId: string,
    userSub: string
  ): Promise<ParticipantProfile | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: pkExchange(exchangeId), SK: skParticipant(userSub) },
      })
    );
    return (res.Item as ParticipantProfile | undefined) ?? null;
  }

  async upsertParticipant(
    exchangeId: string,
    participant: ParticipantProfile
  ): Promise<void> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: pkExchange(exchangeId),
          SK: skParticipant(participant.userSub),
          GSI1PK: `USER#${participant.userSub}`,
          GSI1SK: pkExchange(exchangeId),
          entityType: 'PARTICIPANT',
          ...participant,
        },
      })
    );
  }

  async setParticipantEmailOptOut(
    exchangeId: string,
    userSub: string,
    optOut: boolean
  ): Promise<void> {
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: pkExchange(exchangeId), SK: skParticipant(userSub) },
        UpdateExpression: 'SET emailOptOut = :opt',
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeValues: { ':opt': optOut },
      })
    );
  }

  async listParticipants(exchangeId: string): Promise<ParticipantProfile[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': pkExchange(exchangeId),
          ':prefix': 'PARTICIPANT#',
        },
      })
    );
    return (res.Items ?? []) as ParticipantProfile[];
  }

  async listExclusions(exchangeId: string): Promise<ExclusionRule[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': pkExchange(exchangeId),
          ':prefix': 'EXCLUSION#',
        },
      })
    );
    return (res.Items ?? []) as ExclusionRule[];
  }

  async putExclusionRules(exchangeId: string, rules: ExclusionRule[]): Promise<void> {
    if (rules.length === 0) return;
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: rules.map((rule) => ({
          Put: {
            TableName: this.tableName,
            Item: {
              PK: pkExchange(exchangeId),
              SK: skExclusion(rule.giverSub, rule.receiverSub),
              entityType: 'EXCLUSION',
              ...rule,
            },
          },
        })),
      })
    );
  }

  async deleteExclusionRule(
    exchangeId: string,
    giverSub: string,
    receiverSub: string
  ): Promise<void> {
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: this.tableName,
              Key: {
                PK: pkExchange(exchangeId),
                SK: skExclusion(giverSub, receiverSub),
              },
            },
          },
        ],
      })
    );
  }

  async listAuditLog(exchangeId: string): Promise<AuditEntry[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': pkExchange(exchangeId),
          ':prefix': 'AUDIT#',
        },
        ScanIndexForward: false,
      })
    );
    return (res.Items ?? []) as AuditEntry[];
  }

  async appendAuditEntry(exchangeId: string, entry: AuditEntry): Promise<void> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: pkExchange(exchangeId),
          SK: skAudit(entry.createdAt, entry.auditId),
          entityType: 'AUDIT',
          ...entry,
        },
      })
    );
  }

  async commitInitialDraw(
    exchangeId: string,
    drawnAt: string,
    assignments: AssignmentEdge[],
    auditEntry: AuditEntry
  ): Promise<void> {
    const transactItems: NonNullable<TransactWriteCommandInput['TransactItems']> = [
      {
        Update: {
          TableName: this.tableName,
          Key: { PK: pkExchange(exchangeId), SK: 'META' },
          UpdateExpression: 'SET #status = :drawn, drawnAt = :drawnAt',
          ConditionExpression: '#status = :open',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':drawn': 'DRAWN',
            ':open': 'OPEN',
            ':drawnAt': drawnAt,
          },
        },
      },
      ...assignments.map((edge) => ({
        Put: {
          TableName: this.tableName,
          Item: {
            PK: pkExchange(exchangeId),
            SK: skMatch(edge.giverSub),
            entityType: 'MATCH',
            giverSub: edge.giverSub,
            receiverSub: edge.receiverSub,
            assignedAt: drawnAt,
            version: 1,
            updateReason: 'INITIAL_DRAW',
          },
        },
      })),
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: pkExchange(exchangeId),
            SK: skAudit(auditEntry.createdAt, auditEntry.auditId),
            entityType: 'AUDIT',
            ...auditEntry,
          },
        },
      },
    ];

    await this.docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
  }

  async getMyMatchOnly(exchangeId: string, callerSub: string): Promise<MatchRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: {
          PK: pkExchange(exchangeId),
          SK: skMatch(callerSub),
        },
      })
    );
    return (res.Item as MatchRecord | undefined) ?? null;
  }

  async getAllMatchesForDropoutSolver(exchangeId: string): Promise<MatchRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': pkExchange(exchangeId),
          ':prefix': 'MATCH#',
        },
      })
    );
    return (res.Items ?? []) as MatchRecord[];
  }

  async commitBlindDropout(params: {
    exchangeId: string;
    removedGiverSub: string;
    updatedAssignments: Array<{ giverSub: string; receiverSub: string; nextVersion: number }>;
    nowIso: string;
    auditEntry: AuditEntry;
  }): Promise<void> {
    const { exchangeId, removedGiverSub, updatedAssignments, nowIso, auditEntry } = params;

    const transactItems: NonNullable<TransactWriteCommandInput['TransactItems']> = [
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: pkExchange(exchangeId),
            SK: skParticipant(removedGiverSub),
          },
          UpdateExpression: 'SET #status = :dropped',
          ConditionExpression: '#status = :active',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':dropped': 'DROPPED_OUT',
            ':active': 'ACTIVE',
          },
        },
      },
      {
        Delete: {
          TableName: this.tableName,
          Key: {
            PK: pkExchange(exchangeId),
            SK: skMatch(removedGiverSub),
          },
        },
      },
      ...updatedAssignments.flatMap((update) => [
        {
          Put: {
            TableName: this.tableName,
            Item: {
              PK: pkExchange(exchangeId),
              SK: skMatch(update.giverSub),
              entityType: 'MATCH',
              giverSub: update.giverSub,
              receiverSub: update.receiverSub,
              assignedAt: nowIso,
              version: update.nextVersion,
              updateReason: 'BLIND_DROPOUT_REASSIGNMENT',
            },
          },
        },
        {
          Update: {
            TableName: this.tableName,
            Key: {
              PK: pkExchange(exchangeId),
              SK: skParticipant(update.giverSub),
            },
            UpdateExpression: 'SET matchVersion = :v, matchUpdatedAt = :ts',
            ExpressionAttributeValues: {
              ':v': update.nextVersion,
              ':ts': nowIso,
            },
          },
        },
      ]),
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: pkExchange(exchangeId),
            SK: skAudit(auditEntry.createdAt, auditEntry.auditId),
            entityType: 'AUDIT',
            ...auditEntry,
          },
        },
      },
    ];

    await this.docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
  }

  async seedDemoParticipants(
    exchangeId: string,
    participants: ParticipantProfile[],
    exclusions: ExclusionRule[],
    auditEntry: AuditEntry
  ): Promise<void> {
    const transactItems: NonNullable<TransactWriteCommandInput['TransactItems']> = [
      ...participants.map((p) => ({
        Put: {
          TableName: this.tableName,
          Item: {
            PK: pkExchange(exchangeId),
            SK: skParticipant(p.userSub),
            GSI1PK: `USER#${p.userSub}`,
            GSI1SK: pkExchange(exchangeId),
            entityType: 'PARTICIPANT',
            ...p,
          },
        },
      })),
      ...exclusions.map((rule) => ({
        Put: {
          TableName: this.tableName,
          Item: {
            PK: pkExchange(exchangeId),
            SK: skExclusion(rule.giverSub, rule.receiverSub),
            entityType: 'EXCLUSION',
            ...rule,
          },
        },
      })),
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: pkExchange(exchangeId),
            SK: skAudit(auditEntry.createdAt, auditEntry.auditId),
            entityType: 'AUDIT',
            ...auditEntry,
          },
        },
      },
    ];

    await this.docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
  }

  async consumeBedrockQuota(
    userSub: string,
    utcDate: string,
    limit: number,
    ttlEpochSeconds: number
  ): Promise<{ allowed: boolean; count: number }> {
    try {
      const res = await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: pkRateLimit(userSub, utcDate), SK: 'BEDROCK' },
          UpdateExpression:
            'SET requestCount = if_not_exists(requestCount, :zero) + :inc, #ttl = :ttl, entityType = :et',
          ConditionExpression:
            'attribute_not_exists(requestCount) OR requestCount < :limit',
          ExpressionAttributeNames: { '#ttl': 'ttl' },
          ExpressionAttributeValues: {
            ':zero': 0,
            ':inc': 1,
            ':limit': limit,
            ':ttl': ttlEpochSeconds,
            ':et': 'RATELIMIT',
          },
          ReturnValues: 'UPDATED_NEW',
        })
      );
      const count = Number(res.Attributes?.requestCount ?? 1);
      return { allowed: true, count };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'ConditionalCheckFailedException') {
        return { allowed: false, count: limit };
      }
      throw err;
    }
  }

  async refundBedrockQuota(userSub: string, utcDate: string): Promise<void> {
    try {
      await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: pkRateLimit(userSub, utcDate), SK: 'BEDROCK' },
          UpdateExpression: 'SET requestCount = requestCount - :dec',
          ConditionExpression: 'requestCount > :zero',
          ExpressionAttributeValues: {
            ':dec': 1,
            ':zero': 0,
          },
        })
      );
    } catch {
      // Ignore refund race if counter already 0 or expired
    }
  }

  async getGiverBudget(
    exchangeId: string,
    giverSub: string
  ): Promise<GiverBudgetEntry | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: pkExchange(exchangeId), SK: skBudget(giverSub) },
      })
    );
    return (res.Item as GiverBudgetEntry | undefined) ?? null;
  }

  async upsertGiverBudget(entry: GiverBudgetEntry): Promise<void> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: pkExchange(entry.exchangeId),
          SK: skBudget(entry.giverSub),
          entityType: 'BUDGET',
          ...entry,
        },
      })
    );
  }
}
