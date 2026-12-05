import { pageFor } from '@/lib/current-session';
import { AssistantScreen } from './assistant-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <AssistantScreen />;
}
