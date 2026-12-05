import { pageFor } from '@/lib/current-session';
import { PriceBookScreen } from './price-book-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <PriceBookScreen id={(await params).id} />;
}
