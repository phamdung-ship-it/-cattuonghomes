import { pageFor } from '@/lib/current-session';
import { BenchmarkScreen } from './benchmark-screen';

export default async function Page() {
  await pageFor('system.ai', 'pm.aiBenchmark');
  return <BenchmarkScreen />;
}
