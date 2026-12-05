import { pageFor } from '@/lib/current-session';
import { IntegratedListScreen } from './list-screen';

export default async function Page() {
  await pageFor();
  return <IntegratedListScreen />;
}
