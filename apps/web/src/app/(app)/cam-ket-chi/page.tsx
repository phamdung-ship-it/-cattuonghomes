import { pageFor } from '@/lib/current-session';
import { CommitmentsScreen } from './commitments-screen';

export default async function Page() {
  await pageFor();
  return <CommitmentsScreen />;
}
