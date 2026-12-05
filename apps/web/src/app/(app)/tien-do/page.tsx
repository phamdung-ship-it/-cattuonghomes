import { pageFor } from '@/lib/current-session';
import { ProgressScreen } from './progress-screen';

export default async function Page() {
  await pageFor();
  return <ProgressScreen />;
}
