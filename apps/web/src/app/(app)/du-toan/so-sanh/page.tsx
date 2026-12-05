import { pageFor } from '@/lib/current-session';
import { CompareScreen } from './compare-screen';

export default async function Page() {
  await pageFor();
  return <CompareScreen />;
}
