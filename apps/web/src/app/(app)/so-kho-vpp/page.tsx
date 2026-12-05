import { pageFor } from '@/lib/current-session';
import { StationeryBook } from './stationery-book';

export default async function Page() {
  await pageFor('ops.assets', 'ops.assets.view', 'ops.staff', 'ops.staff.view');
  return <StationeryBook />;
}
