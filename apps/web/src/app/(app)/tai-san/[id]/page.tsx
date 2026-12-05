import { pageFor } from '@/lib/current-session';
import { AssetScreen } from './asset-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <AssetScreen id={(await params).id} />;
}
