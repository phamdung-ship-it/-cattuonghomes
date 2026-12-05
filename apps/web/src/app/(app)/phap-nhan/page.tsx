import { pageFor } from '@/lib/current-session';
import { EntitiesScreen } from './entities-screen';

/** Pháp chế keeps the record; the system administrator keeps code, name and tax code. */
export default async function EntitiesPage() {
  await pageFor('system.entities', 'legal.view', 'system.entities.view');
  return <EntitiesScreen />;
}
