import { pageFor } from '@/lib/current-session';
import { DossiersScreen } from './dossiers-screen';

export default async function Page() {
  await pageFor();
  return <DossiersScreen />;
}
