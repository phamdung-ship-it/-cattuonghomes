import { redirect } from 'next/navigation';

/** The project queue became the Khối inbox, filtered to the project. */
export default async function Page({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { project } = await searchParams;
  redirect(project ? `/hop-nap?project=${encodeURIComponent(project)}` : '/hop-nap');
}
