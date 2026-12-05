import { pageFor } from '@/lib/current-session';
import { AccessScreen } from './access-screen';

export default async function Page() {
  await pageFor('ic.view', 'system.audit');
  return <AccessScreen />;
}
