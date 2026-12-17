import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';

export interface AuthenticatedCaller {
  sub: string;
  email: string;
  displayName: string;
}

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

/**
 * Extracts and validates the authenticated caller identity strictly from
 * API Gateway's verified Cognito JWT authorizer claims.
 * Never trusts user IDs supplied in request payloads or query parameters.
 */
export function requireAuthenticatedCaller(
  event: APIGatewayProxyEventV2WithJWTAuthorizer
): AuthenticatedCaller {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const rawSub = claims?.sub;

  if (typeof rawSub !== 'string' || rawSub.trim().length === 0) {
    throw new HttpError(401, 'Unauthorized: valid Cognito JWT sub claim is required.');
  }

  const email = typeof claims?.email === 'string' ? claims.email : '';
  const nameClaim = typeof claims?.name === 'string' ? claims.name : '';
  const usernameClaim =
    typeof claims?.['cognito:username'] === 'string' ? claims['cognito:username'] : '';

  const fallbackName = email ? email.split('@')[0] : 'Participant';
  const displayName = (nameClaim || usernameClaim || fallbackName).trim();

  return {
    sub: rawSub.trim(),
    email,
    displayName,
  };
}
