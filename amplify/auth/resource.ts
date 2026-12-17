import { defineAuth } from '@aws-amplify/backend';

/**
 * Amazon Cognito User Pool configuration for Secret Santa, Sorted.
 * Uses email-based sign-up/sign-in within Cognito's Always Free tier (50,000 MAUs).
 */
export const auth = defineAuth({
  loginWith: {
    email: true,
  },
  userAttributes: {
    preferredUsername: {
      required: false,
      mutable: true,
    },
  },
});
