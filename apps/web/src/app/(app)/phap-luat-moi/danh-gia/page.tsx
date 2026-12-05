import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ComplianceScreen } from '../../ho-so-phap-ly/compliance-screen';

export default async function Page() {
  const session = await pageFor();
  return <ComplianceScreen view="law" full={can(session, 'legal.view')} canEdit={can(session, 'legal.records')} />;
}
