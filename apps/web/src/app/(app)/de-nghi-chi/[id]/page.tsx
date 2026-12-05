import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { SpendScreen } from './spend-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const session = await pageFor();
  return <SpendScreen id={(await params).id} canContract={can(session, 'fin.pay')} />;
}
