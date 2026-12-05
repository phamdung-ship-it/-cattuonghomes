import { pageFor } from '@/lib/current-session';
import { ControlDashboard } from './dashboard-screen';

export default async function Page() {
  await pageFor('ic.view');
  return <ControlDashboard />;
}
