import { pageFor } from '@/lib/current-session';
import { CalendarScreen } from './calendar-screen';

export default async function Page() {
  await pageFor();
  return <CalendarScreen />;
}
