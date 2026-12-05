import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ContractScreen } from './contract-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const session = await pageFor('sale.view');
  const { id } = await params;
  return <ContractScreen id={id} canReceive={can(session, 'sale.receipts')} canBan={can(session, 'sale.ban')} canCall={can(session, 'sale.receipts', 'sale.crm', 'sale.care')} />;
}
