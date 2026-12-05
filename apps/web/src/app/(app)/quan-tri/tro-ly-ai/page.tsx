import { pageFor } from '@/lib/current-session';
import { AiAdminScreen } from './ai-admin-screen';

export default async function Page() {
  await pageFor('system.ai');
  return <AiAdminScreen />;
}
