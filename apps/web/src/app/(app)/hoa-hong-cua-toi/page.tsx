import { agentOnly } from './agent';
import { pageFor } from '@/lib/current-session';
import { MyCommissionScreen } from './my-commission-screen';

export default async function Page() {
  const session = await pageFor();
  return <MyCommissionScreen agent={agentOnly(session)} />;
}
