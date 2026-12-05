import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { WarrantyScreen } from './warranty-screen';

export default async function Page() {
  const session = await pageFor();
  return <WarrantyScreen canRecord={can(session, 'pm.site')} canClose={can(session, 'pm.site.sign')} canSeeContracts={can(session, 'pm.contracts.view')} canEditContracts={can(session, 'pm.contracts')} />;
}
