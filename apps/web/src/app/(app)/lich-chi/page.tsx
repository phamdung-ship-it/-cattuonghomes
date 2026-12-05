import { pageFor } from '@/lib/current-session';
import { DailyScreen } from './daily-screen';

export default async function Page() {
  await pageFor();
  return <DailyScreen />;
}
