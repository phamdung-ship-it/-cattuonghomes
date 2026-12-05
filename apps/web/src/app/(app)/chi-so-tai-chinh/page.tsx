import { pageFor } from '@/lib/current-session';
import { ManagementScreen } from './management-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <ManagementScreen kind="kpi" />;
}
