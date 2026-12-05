import { pageFor } from '@/lib/current-session';
import { GuaranteesScreen } from './guarantees-screen';

export default async function Page() {
  await pageFor();
  return <GuaranteesScreen />;
}
