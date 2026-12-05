import { pageFor } from '@/lib/current-session';
import { TemplatesScreen } from './templates-screen';

export default async function Page() {
  await pageFor();
  return <TemplatesScreen />;
}
