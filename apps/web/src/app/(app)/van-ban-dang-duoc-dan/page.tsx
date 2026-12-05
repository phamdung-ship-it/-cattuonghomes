import { pageFor } from '@/lib/current-session';
import { CitationsScreen } from './screen';

export default async function Page() {
  await pageFor();
  return <CitationsScreen />;
}
