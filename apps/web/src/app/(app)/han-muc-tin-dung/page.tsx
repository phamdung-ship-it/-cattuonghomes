import { pageFor } from '@/lib/current-session';
import { LimitsScreen } from './limits-screen';

export default async function Page() {
  await pageFor();
  return <LimitsScreen />;
}
