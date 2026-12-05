import { pageFor } from '@/lib/current-session';
import { DataQuality } from './data-quality';

export default async function Page() {
  await pageFor('ops.staff', 'ops.staff.view');
  return <DataQuality />;
}
