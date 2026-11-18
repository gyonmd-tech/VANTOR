import type { Metadata } from 'next';
import { Modules } from './modules';

export const metadata: Metadata = { title: 'Modul' };

export default function ModulesPage() {
  return <Modules />;
}
