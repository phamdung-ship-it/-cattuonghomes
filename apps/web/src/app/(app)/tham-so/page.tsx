import { pageFor } from '@/lib/current-session';
import { ParametersScreen } from './parameters-screen';

export default async function Page() {
  await pageFor();
  return <ParametersScreen />;
}
