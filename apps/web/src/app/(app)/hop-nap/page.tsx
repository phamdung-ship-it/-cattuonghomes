import { pageFor } from '@/lib/current-session';
import { InboxScreen } from './inbox-screen';

export default async function Page() {
  await pageFor('pm.dossier.view', 'pm.dossier');
  return <InboxScreen />;
}
