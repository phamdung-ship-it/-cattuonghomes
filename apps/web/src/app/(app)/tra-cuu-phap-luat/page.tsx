import { pageFor } from '@/lib/current-session';
import { LawsScreen } from './laws-screen';

export default async function Page() {
  await pageFor();
  return <LawsScreen />;
}
