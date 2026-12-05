import { pageFor } from '@/lib/current-session';
import { ProfilesScreen } from './profiles-screen';

// Several menu items open this screen with a different query; the key starts it afresh on each one.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageFor();
  return <ProfilesScreen key={JSON.stringify(await searchParams)} />;
}
