import { pageFor } from '@/lib/current-session';
import { ManagementReportsScreen } from './management-screen';
import { PageHeader } from '@home/ui';

export default async function Page() {
  await pageFor('sale.reports');
  return <><PageHeader title="Báo cáo quản trị" /><ManagementReportsScreen /></>;
}
