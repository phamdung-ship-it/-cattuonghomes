import { pageFor } from '@/lib/current-session';
import { LegalMatrixScreen } from './matrix-screen';

export default async function Page() {
  await pageFor('system.positions', 'legal.advice', 'system.positions.view');
  return <LegalMatrixScreen />;
}
