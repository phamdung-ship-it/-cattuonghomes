import { pageFor } from '@/lib/current-session';
import { RuleSetsScreen } from './rule-sets-screen';

export default async function Page() {
  await pageFor();
  return <RuleSetsScreen />;
}
