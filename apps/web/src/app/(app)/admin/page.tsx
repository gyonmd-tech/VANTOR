import type { Metadata } from 'next';
import { Overview } from './overview';

export const metadata: Metadata = { title: 'Ringkasan' };

export default function AdminHome() {
  return <Overview />;
}
