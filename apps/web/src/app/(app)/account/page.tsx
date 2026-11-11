import type { Metadata } from 'next';
import { Account } from './account';

export const metadata: Metadata = { title: 'Profil saya' };

export default function AccountPage() {
  return <Account />;
}
