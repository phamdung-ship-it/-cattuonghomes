import { pageFor } from '@/lib/current-session';
import { AnnualPlanScreen } from './annual-plan-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <AnnualPlanScreen id={(await params).id} />;
}
