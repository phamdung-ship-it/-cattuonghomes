import { pageFor } from '@/lib/current-session';
import { HandbookScreen } from './handbook-screen';

export default async function Page() {
  await pageFor();
  return <HandbookScreen />;
}
