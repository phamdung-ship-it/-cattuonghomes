import { pageFor } from '@/lib/current-session';
import { PurchasesScreen } from './purchases-screen';

export default async function Page() {
  await pageFor();
  return <PurchasesScreen />;
}
