import { pageFor } from '@/lib/current-session';
import { PlanScreen } from './plan-screen';

/** Everyone reads the legal plan; the API decides who plans, freezes the baseline or decides an extension. */
export default async function Page() {
  await pageFor();
  return <PlanScreen />;
}
