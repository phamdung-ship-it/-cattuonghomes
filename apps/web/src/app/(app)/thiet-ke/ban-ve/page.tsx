import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { CatalogueScreen } from './catalogue-screen';

export default async function Page() {
  const session = await pageFor();
  return <CatalogueScreen canEdit={can(session, 'pm.design')} />;
}
