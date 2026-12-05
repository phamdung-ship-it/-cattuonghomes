import { pageFor } from '@/lib/current-session';
import { DraftsScreen } from './drafts-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <DraftsScreen />;
}
