import { pageFor } from '@/lib/current-session';
import { WbsScreen } from './wbs-screen';

export default async function Page() {
  await pageFor();
  return <WbsScreen />;
}
