import { pageFor } from '@/lib/current-session';
import { LegalRolesScreen } from './roles-screen';

export default async function Page() {
  await pageFor('system.positions', 'legal.advice', 'system.positions.view');
  return <LegalRolesScreen />;
}
