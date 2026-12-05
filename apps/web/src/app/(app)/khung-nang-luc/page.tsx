import { pageFor } from '@/lib/current-session';
import { FrameworkScreen } from './framework-screen';

export default async function Page() {
  await pageFor();
  return <FrameworkScreen />;
}
