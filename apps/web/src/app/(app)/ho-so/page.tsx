import { pageFor } from '@/lib/current-session';
import { DossierScreen } from './dossier-screen';

export default async function Page() {
  await pageFor('pm.dossier.view', 'pm.dossier');
  return <DossierScreen />;
}
