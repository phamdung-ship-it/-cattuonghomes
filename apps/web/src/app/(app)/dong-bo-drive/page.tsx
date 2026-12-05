import { pageFor } from '@/lib/current-session';
import { DriveSyncScreen } from './drive-sync-screen';

export default async function DriveSyncPage() {
  await pageFor('system.ai');
  return <DriveSyncScreen />;
}
