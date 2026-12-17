'use client';

import type { ReactNode } from 'react';
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { Gift, LogOut, Moon, ShieldCheck, Sparkles, Sun } from 'lucide-react';
import Link from 'next/link';
import { useTheme } from './ThemeProvider';

function ThemeToggleButton() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === 'midnight' ? 'Switch to light theme' : 'Switch to Midnight Snow theme'}
      className="inline-flex items-center gap-1.5 rounded-xl sss-subtle px-3 py-2 text-xs font-semibold transition hover:opacity-90"
    >
      {theme === 'midnight' ? (
        <>
          <Sun className="w-3.5 h-3.5 text-[#F5C451]" />
          <span>Light</span>
        </>
      ) : (
        <>
          <Moon className="w-3.5 h-3.5 text-[#1B5E3F]" />
          <span>Midnight Snow</span>
        </>
      )}
    </button>
  );
}

export function AuthShell({ children }: { children: ReactNode }) {
  const { authStatus, user, signOut } = useAuthenticator((context) => [
    context.authStatus,
    context.user,
  ]);

  if (authStatus !== 'authenticated') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12">
        <div className="fixed top-4 right-4 z-30">
          <ThemeToggleButton />
        </div>
        <div className="max-w-md w-full text-center mb-8">
          <div className="inline-flex items-center gap-2 rounded-full sss-card px-4 py-1.5 text-xs font-semibold mb-4">
            <ShieldCheck className="w-4 h-4 text-[#F5C451]" />
            <span>Zero-Knowledge Cognito Auth</span>
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight">
            Secret Santa, Sorted
          </h1>
          <p className="mt-3 text-sm sm:text-base sss-muted">
            Cross-city gift exchanges with graph-verified exclusions and blind late-dropout recovery.
          </p>
        </div>

        <div className="w-full max-w-md rounded-2xl bg-white p-4 sm:p-6 shadow-2xl border border-slate-200 text-slate-900">
          <Authenticator signUpAttributes={['email']} loginMechanisms={['email']} />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header
        style={{ background: 'var(--header-bg)', borderColor: 'var(--border-card)' }}
        className="border-b backdrop-blur-md sticky top-0 z-30"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl sss-btn-primary shadow-sm transition group-hover:scale-105">
              <Gift className="w-5 h-5" />
            </span>
            <div>
              <span className="font-display text-lg font-bold block leading-none">
                Secret Santa, Sorted
              </span>
              <span className="text-[11px] sss-muted flex items-center gap-1 mt-0.5">
                <Sparkles className="w-3 h-3 text-[#F5C451]" />
                Zero-Knowledge Gift Exchange
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2.5">
            <ThemeToggleButton />
            <span className="hidden md:inline-block text-xs sss-subtle rounded-full px-3 py-1.5">
              {user?.signInDetails?.loginId ?? user?.username}
            </span>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 rounded-xl sss-subtle text-xs font-semibold px-3 py-2 transition hover:opacity-85"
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
