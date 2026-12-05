import { pageFor } from '@/lib/current-session';
import { MilestoneRegister } from './register-screen';

export default async function Page() {
  await pageFor();
  return <MilestoneRegister />;
}
