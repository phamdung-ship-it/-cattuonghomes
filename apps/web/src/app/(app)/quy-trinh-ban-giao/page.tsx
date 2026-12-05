import { pageFor } from '@/lib/current-session';
import { FlowScreen } from './flow-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <FlowScreen />;
}
