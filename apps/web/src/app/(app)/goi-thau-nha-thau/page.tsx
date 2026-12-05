import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { PackagesScreen } from '../goi-thau-va-du-toan/packages-screen';

/** MN-32 «Gói thầu và nhà thầu» of the Khối's QLDA menu, with MN-08's estimates: one list of the project's packages. */
export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <PackagesScreen canEdit={can(session, 'pm.contracts')} canPay={can(session, 'pm.payments')} />;
}
