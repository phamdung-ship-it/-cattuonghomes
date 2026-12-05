import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { StepsScreen } from './steps-screen';

export default async function Page() {
  const session = await pageFor();
  return <StepsScreen canContracts={can(session, 'pm.contracts.view')} />;
}
