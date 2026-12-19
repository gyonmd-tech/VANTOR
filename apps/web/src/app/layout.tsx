import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { DemoBanner } from '@/components/demo-banner';
import { DEMO_TODAY, demoClockScript } from '@/lib/demo';
import { Providers } from './providers';
import './globals.css';

// Vantor Brand System (ADR-036): Inter for the interface, JetBrains Mono for document numbers and codes.
const inter = Inter({ variable: '--font-inter', subsets: ['latin'] });
const jetbrainsMono = JetBrains_Mono({ variable: '--font-jetbrains-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: { default: 'Vantor ERP', template: '%s · Vantor ERP' },
  description: 'ERP distributor — PT Sumber Makmur Distribusi',
};

export const viewport = { themeColor: '#0F141B' };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="id" className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}>
      {DEMO_TODAY ? (
        <head>
          {/* Public demo: pin the browser's "today" to the demo day before any app code runs. */}
          <script dangerouslySetInnerHTML={{ __html: demoClockScript(DEMO_TODAY) }} />
        </head>
      ) : null}
      <body className="min-h-full font-sans">
        <Providers>{children}</Providers>
        <DemoBanner />
      </body>
    </html>
  );
}
