import { pageFor } from '@/lib/current-session';
import { AuthoritiesScreen } from './authorities-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <AuthoritiesScreen />;
}
