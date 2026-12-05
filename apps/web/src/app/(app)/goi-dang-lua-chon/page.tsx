import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { SelectionScreen } from './selection-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <SelectionScreen canEdit={can(session, 'pm.contracts')} canPay={can(session, 'pm.payments')} />;
}
