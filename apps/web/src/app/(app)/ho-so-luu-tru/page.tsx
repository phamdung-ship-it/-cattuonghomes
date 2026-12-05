import { pageFor } from '@/lib/current-session';
import { RecordsScreen } from './records-screen';

export default async function Page() {
  await pageFor();
  return <RecordsScreen />;
}
