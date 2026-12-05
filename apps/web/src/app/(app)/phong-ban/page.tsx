import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { DepartmentsScreen } from './departments-screen';

export default async function DepartmentsPage() {
  const session = await pageFor('system.positions', 'system.positions.view');
  return <DepartmentsScreen canEdit={can(session, 'system.positions')} />;
}
