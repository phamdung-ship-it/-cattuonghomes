import { pageFor } from '@/lib/current-session';
import { ObjectivesScreen } from './objectives-screen';

export default async function Page() {
  await pageFor();
  return <ObjectivesScreen />;
}
