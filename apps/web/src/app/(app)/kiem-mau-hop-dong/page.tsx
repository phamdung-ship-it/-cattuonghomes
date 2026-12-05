import { pageFor } from '@/lib/current-session';
import { SampleAuditsScreen } from './screen';

export default async function Page() {
  await pageFor('pm.vouchers.confirm', 'pm.contracts.view');
  return <SampleAuditsScreen />;
}
