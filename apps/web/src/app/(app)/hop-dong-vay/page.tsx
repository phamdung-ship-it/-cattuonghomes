import { pageFor } from '@/lib/current-session';
import { TermsScreen } from './terms-screen';

export default async function Page() {
  await pageFor();
  return <TermsScreen />;
}
