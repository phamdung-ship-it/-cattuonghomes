import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { CatalogsScreen } from './catalogs-screen';
import { MasterDataScreen } from './master-data-screen';
import { SharedCatalogScreen } from './shared-catalog-screen';

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await pageFor();
  const tab = (await searchParams).tab;
  if (tab === 'tai-chinh') return <SharedCatalogScreen />;
  return tab === 'du-an' ? <MasterDataScreen canPreview={can(session, 'pm.plan.edit', 'pm.t1')} /> : <CatalogsScreen />;
}
