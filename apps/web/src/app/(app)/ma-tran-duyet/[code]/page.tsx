import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { RuleScreen } from './rule-screen';

export default async function RulePage({ params }: { params: Promise<{ code: string }> }) {
  const session = await currentSession();
  return <RuleScreen code={(await params).code} canEdit={!!session && can(session, 'system.approvalRules')} />;
}
