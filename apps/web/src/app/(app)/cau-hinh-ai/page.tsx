import { pageFor } from '@/lib/current-session';
import { AiSettingsScreen } from './ai-settings-screen';

export default async function AiSettingsPage() {
  await pageFor('system.ai');
  return <AiSettingsScreen />;
}
