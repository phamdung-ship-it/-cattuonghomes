import { pageFor } from '@/lib/current-session';
import { FormsScreen } from './forms-screen';

export default async function Page() {
  await pageFor();
  return <FormsScreen />;
}
