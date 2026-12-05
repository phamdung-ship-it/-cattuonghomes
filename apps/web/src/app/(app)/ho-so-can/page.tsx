import { pageFor } from '@/lib/current-session';
import { DossierScreen } from './dossier-screen';

export default async function Page({ searchParams }: { searchParams: Promise<{ unit?: string; contract?: string; units?: string }> }) {
  await pageFor('sale.view');
  const q = await searchParams;
  return <DossierScreen unit={q.unit ?? null} contract={q.contract ?? null} units={(q.units ?? '').split(',').filter(Boolean)} />;
}
