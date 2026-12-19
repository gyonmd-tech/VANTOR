import type { Metadata } from 'next';
import { Suspense } from 'react';
import { VantorLogo } from '@/components/brand';
import { DEMO_PASSWORD, isDemo } from '@/lib/demo';
import { DemoAccounts } from './demo-accounts';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Masuk' };

/** Sign-in (design 10–12): soft blurred brand colors, one centered white card. */
export default function LoginPage() {
  return (
    <div className="flex min-h-dvh bg-[#F4F5F8] text-[#0F141B] sm:p-6">
      <div className="relative flex flex-1 flex-col items-center overflow-hidden bg-[#ECEEF3] px-4 py-5 sm:rounded-[32px] sm:py-7">
        <div aria-hidden="true" className="pointer-events-none absolute -top-[20%] -left-[12%] h-[90%] w-[70%] rounded-full bg-[#C6EA1E] opacity-45 blur-[120px]" />
        <div aria-hidden="true" className="pointer-events-none absolute top-[10%] -right-[10%] h-[80%] w-[55%] rounded-full bg-[#D3E1F7] opacity-90 blur-[120px]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-[35%] left-[25%] h-[70%] w-[60%] rounded-full bg-[#D9DCE4] opacity-90 blur-[130px]" />
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1392 852" preserveAspectRatio="xMidYMid slice" fill="none" stroke="#0F141B" strokeOpacity="0.07" strokeWidth="1.5">
          <g transform="translate(980 520)">
            <rect width="420" height="160" rx="6" />
            <path d="M0 53h420M0 106h420M105 0v160M210 0v160M315 0v160" />
          </g>
          <path d="M-20 700C120 700 160 560 300 560S440 660 560 620" />
          <path d="M-20 730C120 730 160 600 300 600S440 690 560 650" strokeDasharray="4 7" />
        </svg>
        <header className="relative flex w-full max-w-[1200px] items-center justify-between">
          <VantorLogo variant="primary" height={26} />
        </header>
        <main className="relative flex w-full flex-1 flex-col items-center justify-center gap-4 py-8 sm:py-10">
          {/* Public demo: visitors only pick a role (one click); no username/password form. */}
          {isDemo && DEMO_PASSWORD ? (
            <DemoAccounts />
          ) : (
            <Suspense>
              <LoginForm />
            </Suspense>
          )}
        </main>
      </div>
    </div>
  );
}
