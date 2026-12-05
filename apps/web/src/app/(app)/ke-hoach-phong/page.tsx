import { pageFor } from '@/lib/current-session';
import { DeptScreen } from './dept-screen';

export default async function Page() {
  await pageFor();
  return <DeptScreen />;
}
