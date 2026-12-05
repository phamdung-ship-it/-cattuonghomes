import { pageFor } from '@/lib/current-session';
import { DataTemplatesScreen } from './data-templates-screen';

export default async function Page() {
  await pageFor();
  return <DataTemplatesScreen />;
}
