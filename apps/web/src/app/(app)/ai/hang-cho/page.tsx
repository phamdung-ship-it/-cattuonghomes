import { pageFor } from '@/lib/current-session';
import { AiQueueScreen } from './queue-screen';

export default async function Page() {
  await pageFor('pm.intake', 'pm.intake.view');
  return <AiQueueScreen />;
}
