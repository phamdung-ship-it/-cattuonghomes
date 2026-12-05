import { pageFor } from '@/lib/current-session';
import { NewProjectScreen } from './new-project-screen';

export default async function Page() {
  await pageFor('catalog.projects');
  return <NewProjectScreen />;
}
