import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ImpactsScreen } from './impacts-screen';

export default async function Page() {
  const session = await pageFor('legal.view');
  return <ImpactsScreen canCard={can(session, 'legal.records')} />;
}
