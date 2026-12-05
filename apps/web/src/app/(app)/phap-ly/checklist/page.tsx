import { pageFor } from '@/lib/current-session';
import { ChecklistScreen } from './checklist-screen';

export default async function Page() {
  await pageFor();
  return <ChecklistScreen />;
}
