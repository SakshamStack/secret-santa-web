'use client';

import type { ReactNode } from 'react';
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { Gift, LogOut, ShieldCheck, Sparkles } from 'lucide-react';
import Link from 'next/link';

export function AuthShell({ children }: { children: ReactNode }) {
  const { authStatus, user, signOut } = useAuthenticator((context) => [
    context.authStatus,
    context.user,
  ]);

  if (authStatus !== 'authenticated') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12">
        <div className="max-w-md w-full text-center mb-8">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-4 py-1.5 text-xs font-medium text-gold-400 mb-4 backdrop-blur">
            <ShieldCheck className="w-4 h-4" />
            Zero-Knowledge Cognito Auth
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-white tracking-tight">
            Secret Santa, Sorted
          </h1>
          <p className="mt-3 text-sm sm:text-base text-emerald-100/80">
            Cross-city gift exchanges with graph-verified exclusions and blind late-dropout recovery.
          </p>
        </div>

        <div className="w-full max-w-md rounded-2xl bg-white/95 p-4 sm:p-6 shadow-2xl border border-white/20">
          <Authenticator
            signUpAttributes={['email']}
            loginMechanisms={['email']}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-white/10 bg-pine-950/75 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cranberry-600 text-white shadow-sm group-hover:bg-cranberry-500 transition">
              <Gift className="w-5 h-5" />
            </span>
            <div>
              <span className="font-display text-lg font-bold text-white block leading-none">
                Secret Santa, Sorted
              </span>
              <span className="text-[11px] text-emerald-200/75 flex items-center gap-1 mt-0.5">
                <Sparkles className="w-3 h-3 text-gold-400" />
                Zero-Knowledge Gift Exchange
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-block text-xs text-emerald-100/80 bg-white/10 border border-white/10 rounded-full px-3 py-1">
              {user?.signInDetails?.loginId ?? user?.username}
            </span>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium px-3 py-2 border border-white/15 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8">
        {children}
      </main>
    </div>
  );
}
