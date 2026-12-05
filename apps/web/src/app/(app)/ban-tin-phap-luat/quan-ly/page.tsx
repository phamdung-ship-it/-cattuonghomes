import { pageFor } from '@/lib/current-session';
import { ManageScreen } from './manage-screen';

export default async function Page() {
  await pageFor('legal.records');
  return <ManageScreen />;
}
