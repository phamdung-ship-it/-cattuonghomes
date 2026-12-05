import { pageFor } from '@/lib/current-session';
import { PartnerStatementsScreen } from './partner-statements-screen';

export default async function Page() {
  await pageFor('fin.partner');
  return <PartnerStatementsScreen />;
}
