import { pageFor } from '@/lib/current-session';
import { MeetingsScreen } from './meetings-screen';

export default async function Page() {
  await pageFor();
  return <MeetingsScreen />;
}
