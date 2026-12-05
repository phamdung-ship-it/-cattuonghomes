import { pageFor } from '@/lib/current-session';
import { EstimatesScreen } from './estimates-screen';

export default async function Page() {
  await pageFor();
  return <EstimatesScreen />;
}
