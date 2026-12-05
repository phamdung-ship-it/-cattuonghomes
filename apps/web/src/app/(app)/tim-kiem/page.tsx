import { pageFor } from '@/lib/current-session';
import { SearchScreen } from './search-screen';

export default async function Page() {
  await pageFor();
  return <SearchScreen />;
}
