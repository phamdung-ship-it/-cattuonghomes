import { pageFor } from '@/lib/current-session';
import { FilingsScreen } from './filings-screen';

export default async function Page() {
  await pageFor();
  return <FilingsScreen />;
}
