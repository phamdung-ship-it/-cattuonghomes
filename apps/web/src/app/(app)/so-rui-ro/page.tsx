import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { RiskRegisterScreen } from './register-screen';

export default async function Page() {
  const session = await pageFor('ic.view', 'ic.risks');
  return <RiskRegisterScreen canEdit={can(session, 'ic.risks', 'ic.work')} />;
}
