import { redirect } from 'next/navigation';

/** Old address of a lot's papers, kept for links already sent. */
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  redirect(`/ho-so-goi-thau/${(await params).code}`);
}
