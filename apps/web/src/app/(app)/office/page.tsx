import type { Metadata } from 'next';
import { Pixelify_Sans } from 'next/font/google';
import { OfficeView } from '@/features/office/office-view';

export const metadata: Metadata = { title: 'Kantor 3D' };

// The game HUD's pixel face (approved visual sample) — loaded on this page only.
const pixel = Pixelify_Sans({ subsets: ['latin'], variable: '--font-pixel' });

export default function Page() {
  return (
    <div className={pixel.variable}>
      <OfficeView />
    </div>
  );
}
