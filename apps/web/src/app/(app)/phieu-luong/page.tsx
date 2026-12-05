import { pageFor } from '@/lib/current-session';
import { PayslipsScreen } from './payslips-screen';

export default async function Page() {
  await pageFor();
  return <PayslipsScreen />;
}
