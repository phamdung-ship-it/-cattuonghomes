import { pageFor } from '@/lib/current-session';
import { LegalReport } from '../report-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <LegalReport />;
}
