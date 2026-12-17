'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Amplify } from 'aws-amplify';
import { Authenticator } from '@aws-amplify/ui-react';

let configured = false;

function configureAmplifyOnce(): boolean {
  if (configured) return true;

  const envUserPoolId = process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID;
  const envClientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
  const envApiUrl = process.env.NEXT_PUBLIC_API_URL;

  if (envUserPoolId && envClientId) {
    Amplify.configure({
      Auth: {
        Cognito: {
          userPoolId: envUserPoolId,
          userPoolClientId: envClientId,
          loginWith: { email: true },
        },
      },
    });
    if (envApiUrl && typeof window !== 'undefined') {
      (window as unknown as { __SSS_API_URL__?: string }).__SSS_API_URL__ = envApiUrl;
    }
    configured = true;
    return true;
  }

  return false;
}

export function AmplifyProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function init() {
      if (configureAmplifyOnce()) {
        if (active) setReady(true);
        return;
      }

      try {
        const res = await fetch('/amplify_outputs.json', { cache: 'no-store' });
        if (!res.ok) {
          throw new Error('amplify_outputs.json not found');
        }
        const outputs = (await res.json()) as {
          auth?: { user_pool_id?: string; user_pool_client_id?: string };
          custom?: { apiUrl?: string };
        };

        if (!outputs.auth?.user_pool_id || !outputs.auth?.user_pool_client_id) {
          throw new Error('Missing Cognito configuration in amplify_outputs.json');
        }

        Amplify.configure(outputs);
        if (outputs.custom?.apiUrl && typeof window !== 'undefined') {
          (window as unknown as { __SSS_API_URL__?: string }).__SSS_API_URL__ =
            outputs.custom.apiUrl;
        }
        configured = true;
        if (active) setReady(true);
      } catch {
        if (active) {
          setConfigError(
            'AWS Amplify outputs not detected yet. Run `npx ampx sandbox` (or copy `amplify_outputs.json` into `public/`) or set `NEXT_PUBLIC_COGNITO_*` and `NEXT_PUBLIC_API_URL`.'
          );
          setReady(true);
        }
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center text-white/90">
        <div className="rounded-2xl bg-pine-900/80 border border-white/15 px-6 py-4 backdrop-blur">
          Loading Secret Santa, Sorted...
        </div>
      </div>
    );
  }

  if (configError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-xl rounded-2xl bg-white p-8 shadow-2xl border border-frost-200">
          <p className="text-xs font-semibold uppercase tracking-widest text-cranberry-600 mb-2">
            AWS Configuration Required
          </p>
          <h1 className="font-display text-2xl font-bold text-pine-900 mb-3">
            Secret Santa, Sorted
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-4">{configError}</p>
          <pre className="rounded-xl bg-slate-950 text-emerald-300 p-4 text-xs overflow-x-auto">
            {`npx ampx sandbox\nCopy-Item amplify_outputs.json public/amplify_outputs.json`}
          </pre>
        </div>
      </div>
    );
  }

  return <Authenticator.Provider>{children}</Authenticator.Provider>;
}
