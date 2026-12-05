import { pageFor } from '@/lib/current-session';
import { QualityScreen } from './quality-screen';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <QualityScreen />;
}
