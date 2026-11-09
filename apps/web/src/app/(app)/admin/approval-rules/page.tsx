import type { Metadata } from 'next';
import { ApprovalRules } from './approval-rules';

export const metadata: Metadata = { title: 'Aturan approval' };

export default function ApprovalRulesPage() {
  return <ApprovalRules />;
}
