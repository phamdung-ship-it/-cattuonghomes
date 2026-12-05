import { pageFor } from '@/lib/current-session';
import { QueueScreen } from './screen';

export default async function Page() {
  await pageFor('pm.intake', 'pm.intake.view');
  return <QueueScreen />;
}
