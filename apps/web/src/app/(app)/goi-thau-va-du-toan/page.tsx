import { redirect } from 'next/navigation';

/** L26 02/12: QLDA and Giao thầu showed the same packages twice; the one list now lives at «Gói thầu và nhà thầu». */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = new URLSearchParams(Object.entries(await searchParams).filter((e): e is [string, string] => !!e[1])).toString();
  redirect(`/goi-thau-nha-thau${q ? `?${q}` : ''}`);
}
