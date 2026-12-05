import { pageFor } from '@/lib/current-session';
import { RetentionScreen } from './retention-screen';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <RetentionScreen />;
}
