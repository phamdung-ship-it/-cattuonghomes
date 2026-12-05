import { pageFor } from '@/lib/current-session';
import { AdminOverview } from './admin-overview';

export default async function Page() {
  await pageFor('ops.assets', 'ops.assets.view', 'ops.staff', 'ops.staff.view');
  return <AdminOverview />;
}
