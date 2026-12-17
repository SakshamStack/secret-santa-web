import type { Metadata } from 'next';
import { Fraunces, Plus_Jakarta_Sans } from 'next/font/google';
import '@aws-amplify/ui-react/styles.css';
import './globals.css';
import { AmplifyProvider } from '@/components/AmplifyProvider';
import { Snowfall } from '@/components/Snowfall';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-plus-jakarta',
});

const fraunces = Fraunces({
  subsets: ['latin'],
  variable: '--font-fraunces',
});

export const metadata: Metadata = {
  title: 'Secret Santa, Sorted | Zero-Knowledge Gift Exchange',
  description:
    'Run cross-city Christmas gift exchanges with graph-verified exclusions, blind late-dropout reassignments, and strict AWS Cognito privacy.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${jakarta.variable} ${fraunces.variable}`}>
      <body className="font-sans antialiased text-slate-900 selection:bg-cranberry-100 selection:text-cranberry-700">
        <Snowfall />
        <AmplifyProvider>
          <div className="relative z-10 min-h-screen flex flex-col">{children}</div>
        </AmplifyProvider>
      </body>
    </html>
  );
}
