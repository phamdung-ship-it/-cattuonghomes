import { pageFor } from '@/lib/current-session';
import { ExecutiveScreen } from './executive-screen';

export default async function Page() {
  const session = await pageFor('legal.view');
  return <ExecutiveScreen canSet={session.admin || session.positions.includes('HOME-ADM-01')} />;
}
