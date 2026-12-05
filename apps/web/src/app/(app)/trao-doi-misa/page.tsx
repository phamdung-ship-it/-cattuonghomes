import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { MisaScreen } from './misa-screen';

export default async function Page() {
  const session = await pageFor('fin.pay', 'fin.cash');
  return <MisaScreen canVouchers={can(session, 'fin.pay')} />;
}
