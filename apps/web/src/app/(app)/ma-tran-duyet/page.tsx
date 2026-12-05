import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { RulesScreen } from './rules-screen';

export default async function RulesPage() {
  const session = await currentSession();
  return <RulesScreen canEdit={!!session && can(session, 'system.approvalRules')} />;
}
