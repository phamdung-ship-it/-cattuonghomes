import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { LetterheadsScreen } from './letterheads-screen';

export default async function Page() {
  const session = await pageFor('legal.view');
  return <LetterheadsScreen register={can(session, 'ops.letters')} />;
}
