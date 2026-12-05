import { pageFor } from '@/lib/current-session';
import { LabourBook } from './labour-book';

export default async function Page() {
  await pageFor('ops.staff', 'ops.staff.view');
  return <LabourBook />;
}
