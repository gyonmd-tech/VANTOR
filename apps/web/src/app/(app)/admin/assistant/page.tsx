import type { Metadata } from 'next';
import { AssistantAdmin } from './assistant-admin';

export const metadata: Metadata = { title: 'Asisten AI' };

export default function AssistantAdminPage() {
  return <AssistantAdmin />;
}
