import { pageFor } from '@/lib/current-session';
import { KnowledgeScreen } from './knowledge-screen';

export default async function Page() {
  await pageFor();
  return <KnowledgeScreen />;
}
