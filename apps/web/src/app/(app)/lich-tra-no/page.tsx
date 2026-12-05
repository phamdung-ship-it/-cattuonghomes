import { pageFor } from '@/lib/current-session';
import { ScheduleScreen } from './schedule-screen';

export default async function Page() {
  await pageFor();
  return <ScheduleScreen />;
}
