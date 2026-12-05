import { pageFor } from '@/lib/current-session';
import { AssetsScreen } from './assets-screen';

// Several menu items open this screen with a different query; the key starts it afresh on each one.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageFor();
  return <AssetsScreen key={JSON.stringify(await searchParams)} />;
}
