import path from 'path';
import { defineBackend } from '@aws-amplify/backend';
import { Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { auth } from './auth/resource.ts';

const backend = defineBackend({
  auth,
});

const apiStack = backend.createStack('SecretSantaApiStack');
const stackAccount = Stack.of(apiStack).account;
const stackRegion = Stack.of(apiStack).region;

const bedrockModelId = process.env.BEDROCK_MODEL_ID || 'us.amazon.nova-micro-v1:0';
const sesFromEmail = process.env.SES_FROM_EMAIL || '';
const unsubscribeSecret =
  process.env.UNSUBSCRIBE_SECRET || `sss-${stackAccount}-${stackRegion}-unsubscribe`;

// Single-table Amazon DynamoDB (On-Demand / Free-Tier friendly + TTL for rate limits)
const table = new dynamodb.Table(apiStack, 'SecretSantaTable', {
  partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
  billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
  timeToLiveAttribute: 'ttl',
  pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: false },
  removalPolicy: RemovalPolicy.DESTROY,
});

table.addGlobalSecondaryIndex({
  indexName: 'GSI1',
  partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
  projectionType: dynamodb.ProjectionType.ALL,
});

// Scheduled Reminder Dispatcher Lambda (Amazon SES + EventBridge Scheduler target)
const reminderLambda = new NodejsFunction(apiStack, 'SecretSantaReminderLambda', {
  entry: path.resolve(process.cwd(), 'lambda/reminder.ts'),
  handler: 'handler',
  runtime: Runtime.NODEJS_20_X,
  memorySize: 256,
  timeout: Duration.seconds(15),
  environment: {
    TABLE_NAME: table.tableName,
    SES_FROM_EMAIL: sesFromEmail,
    UNSUBSCRIBE_SECRET: unsubscribeSecret,
    APP_BASE_URL: process.env.APP_BASE_URL || 'https://secretsantasorted.local',
  },
  bundling: {
    minify: true,
    sourceMap: false,
    externalModules: ['@aws-sdk/*'],
  },
});

table.grantReadWriteData(reminderLambda);
reminderLambda.addToRolePolicy(
  new iam.PolicyStatement({
    effect: iam.Effect.ALLOW,
    actions: ['ses:SendEmail'],
    resources: ['*'],
  })
);

// EventBridge Scheduler IAM execution role (confused-deputy protected)
const schedulerRole = new iam.Role(apiStack, 'SecretSantaSchedulerRole', {
  assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com', {
    conditions: {
      StringEquals: {
        'aws:SourceAccount': stackAccount,
      },
    },
  }),
});
reminderLambda.grantInvoke(schedulerRole);

// Main Zero-Knowledge API + Constrained Derangement, Blind Dropout & Bedrock Helper Lambda
const apiLambda = new NodejsFunction(apiStack, 'SecretSantaApiLambda', {
  entry: path.resolve(process.cwd(), 'lambda/handler.ts'),
  handler: 'handler',
  runtime: Runtime.NODEJS_20_X,
  memorySize: 256,
  timeout: Duration.seconds(15),
  environment: {
    TABLE_NAME: table.tableName,
    BEDROCK_MODEL_ID: bedrockModelId,
    SES_FROM_EMAIL: sesFromEmail,
    UNSUBSCRIBE_SECRET: unsubscribeSecret,
    REMINDER_LAMBDA_ARN: reminderLambda.functionArn,
    SCHEDULER_ROLE_ARN: schedulerRole.roleArn,
    APP_BASE_URL: process.env.APP_BASE_URL || 'https://secretsantasorted.local',
  },
  bundling: {
    minify: true,
    sourceMap: false,
    externalModules: ['@aws-sdk/*'],
  },
});

table.grantReadWriteData(apiLambda);

// Least-privilege Amazon Bedrock permission scoped to inference profile + foundation model
apiLambda.addToRolePolicy(
  new iam.PolicyStatement({
    effect: iam.Effect.ALLOW,
    actions: ['bedrock:InvokeModel'],
    resources: [
      `arn:aws:bedrock:us-east-1:${stackAccount}:inference-profile/${bedrockModelId}`,
      'arn:aws:bedrock:*::foundation-model/amazon.nova-micro-v1:0',
    ],
  })
);

// Scoped EventBridge Scheduler management + PassRole for reminder schedules
apiLambda.addToRolePolicy(
  new iam.PolicyStatement({
    effect: iam.Effect.ALLOW,
    actions: [
      'scheduler:CreateSchedule',
      'scheduler:UpdateSchedule',
      'scheduler:DeleteSchedule',
    ],
    resources: [
      `arn:aws:scheduler:${stackRegion}:${stackAccount}:schedule/default/sss-*`,
    ],
  })
);

apiLambda.addToRolePolicy(
  new iam.PolicyStatement({
    effect: iam.Effect.ALLOW,
    actions: ['iam:PassRole'],
    resources: [schedulerRole.roleArn],
    conditions: {
      StringEquals: {
        'iam:PassedToService': 'scheduler.amazonaws.com',
      },
    },
  })
);

// API Gateway HTTP API with Cognito JWT Authorizer (enforces verified `sub` claim)
const jwtAuthorizer = new HttpUserPoolAuthorizer(
  'CognitoJwtAuthorizer',
  backend.auth.resources.userPool,
  {
    userPoolClients: [backend.auth.resources.userPoolClient],
  }
);

const httpApi = new apigwv2.HttpApi(apiStack, 'SecretSantaHttpApi', {
  apiName: 'SecretSantaSortedHttpApi',
  corsPreflight: {
    allowOrigins: ['*'],
    allowHeaders: ['authorization', 'content-type'],
    allowMethods: [
      apigwv2.CorsHttpMethod.GET,
      apigwv2.CorsHttpMethod.POST,
      apigwv2.CorsHttpMethod.PUT,
      apigwv2.CorsHttpMethod.DELETE,
      apigwv2.CorsHttpMethod.OPTIONS,
    ],
  },
});

const lambdaIntegration = new HttpLambdaIntegration('LambdaIntegration', apiLambda);

httpApi.addRoutes({
  path: '/exchanges',
  methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
  integration: lambdaIntegration,
  authorizer: jwtAuthorizer,
});

httpApi.addRoutes({
  path: '/exchanges/{proxy+}',
  methods: [
    apigwv2.HttpMethod.GET,
    apigwv2.HttpMethod.POST,
    apigwv2.HttpMethod.PUT,
    apigwv2.HttpMethod.DELETE,
  ],
  integration: lambdaIntegration,
  authorizer: jwtAuthorizer,
});

// Public one-click signed-token email unsubscribe endpoint (no Cognito JWT required)
httpApi.addRoutes({
  path: '/unsubscribe',
  methods: [apigwv2.HttpMethod.GET],
  integration: lambdaIntegration,
});

backend.addOutput({
  custom: {
    apiUrl: httpApi.apiEndpoint,
  },
});
