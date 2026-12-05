import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ProjectsScreen } from '../san-pham/projects-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <ProjectsScreen canCreate={can(session, 'catalog.projects')} />;
}
