import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { NewLawsScreen } from './new-laws-screen';

export default async function Page() {
  const session = await pageFor('legal.view');
  return <NewLawsScreen canEdit={can(session, 'legal.records')} />;
}
