import path from 'path';
import { defineBackend } from '@aws-amplify/backend';
import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { auth } from './auth/resource.ts';

const backend = defineBackend({
  auth,
});

const apiStack = backend.createStack('SecretSantaApiStack');

// Single-table Amazon DynamoDB (On-Demand / Free-Tier friendly)
const table = new dynamodb.Table(apiStack, 'SecretSantaTable', {
  partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
  billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
  pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: false },
  removalPolicy: RemovalPolicy.DESTROY,
});

table.addGlobalSecondaryIndex({
  indexName: 'GSI1',
  partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
  projectionType: dynamodb.ProjectionType.ALL,
});

// Zero-knowledge API + Constrained Derangement & Blind Dropout Lambda
const apiLambda = new NodejsFunction(apiStack, 'SecretSantaApiLambda', {
  entry: path.resolve(process.cwd(), 'lambda/handler.ts'),
  handler: 'handler',
  runtime: Runtime.NODEJS_20_X,
  memorySize: 256,
  timeout: Duration.seconds(15),
  environment: {
    TABLE_NAME: table.tableName,
  },
  bundling: {
    minify: true,
    sourceMap: false,
    externalModules: ['@aws-sdk/*'],
  },
});

table.grantReadWriteData(apiLambda);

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

backend.addOutput({
  custom: {
    apiUrl: httpApi.apiEndpoint,
  },
});
