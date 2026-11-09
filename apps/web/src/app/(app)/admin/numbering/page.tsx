import type { Metadata } from 'next';
import { Numbering } from './numbering';

export const metadata: Metadata = { title: 'Penomoran dokumen' };

export default function NumberingPage() {
  return <Numbering />;
}
