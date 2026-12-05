import { pageFor } from '@/lib/current-session';
import { LegalMyWorkScreen } from './my-work-screen';

export default async function Page() {
  await pageFor();
  return <LegalMyWorkScreen />;
}
