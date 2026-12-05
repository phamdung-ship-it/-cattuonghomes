import { pageFor } from '@/lib/current-session';
import { PurchaseScreen } from './purchase-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <PurchaseScreen id={(await params).id} />;
}
