import { pageFor } from '@/lib/current-session';
import { AsBuiltScreen } from './as-built-screen';

export default async function Page() {
  await pageFor();
  return <AsBuiltScreen />;
}
