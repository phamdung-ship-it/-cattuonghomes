import { pageFor } from '@/lib/current-session';
import { QualityScreen } from './quality-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <QualityScreen />;
}
