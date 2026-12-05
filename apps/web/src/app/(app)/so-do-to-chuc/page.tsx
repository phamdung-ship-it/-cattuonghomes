import { pageFor } from '@/lib/current-session';
import { OrgChart } from './org-chart';

export default async function Page() {
  await pageFor();
  return <OrgChart />;
}
