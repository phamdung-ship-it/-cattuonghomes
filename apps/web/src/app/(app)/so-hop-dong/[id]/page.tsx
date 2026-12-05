import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ContractScreen } from './contract-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const session = await pageFor('pm.contracts.view');
  const { id } = await params;
  return <ContractScreen id={id} canEdit={can(session, 'pm.contracts')} canPay={can(session, 'pm.payments')} />;
}
