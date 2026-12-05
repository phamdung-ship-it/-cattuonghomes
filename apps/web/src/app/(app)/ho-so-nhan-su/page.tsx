import { pageFor } from '@/lib/current-session';
import { StaffScreen } from './staff-screen';

export default async function Page() {
  await pageFor();
  return <StaffScreen />;
}
