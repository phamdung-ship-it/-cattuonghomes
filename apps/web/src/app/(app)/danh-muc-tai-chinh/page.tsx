import { redirect } from 'next/navigation';

/** L27 02/12: the finance «Danh mục» became the shared catalogue every module reads. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab;
  const list = tab === 'groups' ? 'out' : tab;
  redirect(`/master-data?tab=tai-chinh${list ? `&list=${list}` : ''}`);
}
