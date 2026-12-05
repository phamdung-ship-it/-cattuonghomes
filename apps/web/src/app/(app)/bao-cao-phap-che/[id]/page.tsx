import { pageFor } from '@/lib/current-session';
import { ReportScreen } from './report-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor('legal.view');
  return <ReportScreen id={(await params).id} />;
}
