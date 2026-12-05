import { pageFor } from '@/lib/current-session';
import { ZaloScreen } from './zalo-screen';

export default async function ZaloPage() {
  await pageFor('system.ai');
  return <ZaloScreen />;
}
