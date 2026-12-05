import { pageFor } from '@/lib/current-session';
import { MealsScreen } from './meals-screen';

// The menu opens this screen twice: «Đăng ký suất ăn tháng» and, with ?tab=thu-chi, «Quản lý suất ăn và thu chi».
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageFor();
  return <MealsScreen key={JSON.stringify(await searchParams)} />;
}
