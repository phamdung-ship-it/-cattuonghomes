import { pageFor } from '@/lib/current-session';
import { BriefsScreen } from './briefs-screen';

export default async function Page() {
  await pageFor();
  return <BriefsScreen />;
}
