import { pageFor } from '@/lib/current-session';
import { PlanScreen } from './plan-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <PlanScreen id={(await params).id} />;
}
