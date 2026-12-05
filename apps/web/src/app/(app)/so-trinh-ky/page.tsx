import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { SignIntakeScreen } from './sign-intake-screen';

export default async function Page() {
  const session = await pageFor();
  return <SignIntakeScreen canEdit={can(session, 'ops.letters')} />;
}
