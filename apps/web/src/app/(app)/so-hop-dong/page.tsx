import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ContractsScreen } from './contracts-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <ContractsScreen canEdit={can(session, 'pm.contracts')} canPay={can(session, 'pm.payments')} />;
}
