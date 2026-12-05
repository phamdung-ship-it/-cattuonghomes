import { pageFor } from '@/lib/current-session';
import { BanSheetScreen } from './ban-sheet-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor('sale.view');
  return <BanSheetScreen id={(await params).id} />;
}
