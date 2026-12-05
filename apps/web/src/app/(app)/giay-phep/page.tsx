import { pageFor } from '@/lib/current-session';
import { LicencesScreen } from './licences-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <LicencesScreen />;
}
