import { pageFor } from '@/lib/current-session';
import { AttendanceScreen } from './attendance-screen';

export default async function Page() {
  await pageFor();
  return <AttendanceScreen />;
}
