import { pageFor } from '@/lib/current-session';
import { PayrollScreen } from './payroll-screen';

export default async function Page() {
  await pageFor();
  return <PayrollScreen />;
}
