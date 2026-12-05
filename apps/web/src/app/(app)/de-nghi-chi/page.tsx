import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { SpendsScreen } from './spends-screen';

export default async function Page() {
  const session = await pageFor();
  return <SpendsScreen canSeeAll={can(session, 'fin.view', 'fin.pay')} canContract={can(session, 'fin.pay')} />;
}
