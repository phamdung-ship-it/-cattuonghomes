import { pageFor } from '@/lib/current-session';
import { TimesheetScreen } from './timesheet-screen';

export default async function Page() {
  await pageFor();
  return <TimesheetScreen />;
}
