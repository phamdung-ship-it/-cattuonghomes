import { pageFor } from '@/lib/current-session';
import { MonthScreen } from './month-screen';

export default async function Page() {
  await pageFor();
  return <MonthScreen />;
}
