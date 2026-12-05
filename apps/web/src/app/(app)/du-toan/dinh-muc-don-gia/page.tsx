import { pageFor } from '@/lib/current-session';
import { PriceBooksScreen } from './price-books-screen';

export default async function Page() {
  await pageFor();
  return <PriceBooksScreen />;
}
