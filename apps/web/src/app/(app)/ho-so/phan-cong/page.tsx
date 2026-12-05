import { redirect } from 'next/navigation';

/** Filing assignments are a tab of «Phân công theo dự án» now. */
export default async function Page({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { project } = await searchParams;
  redirect(`/phan-cong?tab=nop-ho-so${project ? `&project=${encodeURIComponent(project)}` : ''}`);
}
