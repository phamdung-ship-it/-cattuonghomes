import { pageFor } from '@/lib/current-session';
import { ChecklistTemplatesScreen } from './templates-screen';

export default async function Page() {
  await pageFor('ic.view');
  return <ChecklistTemplatesScreen />;
}
