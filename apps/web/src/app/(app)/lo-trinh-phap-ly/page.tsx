import { redirect } from 'next/navigation';

/** The legal roadmap is the «Lộ trình thủ tục» tab of «Pháp lý, văn bản». */
export default async function Page({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { project } = await searchParams;
  redirect(`/van-ban-phap-ly?tab=lo-trinh${project ? `&project=${encodeURIComponent(project)}` : ''}`);
}
