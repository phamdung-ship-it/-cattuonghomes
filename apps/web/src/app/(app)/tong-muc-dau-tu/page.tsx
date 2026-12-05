import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { TmdtScreen } from './tmdt-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <TmdtScreen canEdit={can(session, 'pm.payments')} canPay={can(session, 'pm.payments')} />;
}
