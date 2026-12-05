import { pageFor } from '@/lib/current-session';
import { FlowsScreen } from './flows-screen';

export default async function Page() {
  await pageFor();
  return <FlowsScreen />;
}
