import { pageFor } from '@/lib/current-session';
import { OverviewScreen } from './overview-screen';

export default async function Page() {
  await pageFor();
  return <OverviewScreen />;
}
