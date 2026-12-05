import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { TemplatesScreen } from './templates-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <TemplatesScreen canEdit={can(session, 'pm.contracts')} canPay={can(session, 'pm.payments')} />;
}
