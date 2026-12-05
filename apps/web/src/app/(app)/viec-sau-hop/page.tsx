import { pageFor } from '@/lib/current-session';
import { FollowUpScreen } from './follow-up-screen';

export default async function Page() {
  await pageFor();
  return <FollowUpScreen />;
}
