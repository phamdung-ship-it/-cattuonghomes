import { pageFor } from '@/lib/current-session';
import { ModelsScreen } from './models-screen';

export default async function Page() {
  await pageFor();
  return <ModelsScreen />;
}
