import { pageFor } from '@/lib/current-session';
import { RoomsScreen } from './rooms-screen';

// The menu opens this screen twice: «Phòng họp» and, with ?tab=rooms, «Danh mục phòng họp».
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageFor();
  return <RoomsScreen key={JSON.stringify(await searchParams)} />;
}
