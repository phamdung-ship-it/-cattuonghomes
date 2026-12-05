import { pageFor } from '@/lib/current-session';
import { MilestoneScreen } from './milestone-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <MilestoneScreen id={(await params).id} />;
}
