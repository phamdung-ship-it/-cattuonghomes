import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { TemplateScreen } from './template-screen';

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const session = await currentSession();
  return <TemplateScreen code={(await params).code} canEdit={!!session && can(session, 'catalog.projects')} />;
}
