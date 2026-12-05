import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { CatalogScreen } from './catalog-screen';

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const session = await pageFor();
  return <CatalogScreen code={(await params).code} canImport={can(session, 'catalog.shared')} />;
}
