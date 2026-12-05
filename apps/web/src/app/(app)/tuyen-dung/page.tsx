import { pageFor } from '@/lib/current-session';
import { HiringScreen } from './hiring-screen';

export default async function Page() {
  await pageFor();
  return <HiringScreen />;
}
