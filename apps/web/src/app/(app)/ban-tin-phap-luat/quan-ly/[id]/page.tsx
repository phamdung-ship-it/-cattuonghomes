import { pageFor } from '@/lib/current-session';
import { EditorScreen } from './editor-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor('legal.records');
  return <EditorScreen id={(await params).id} />;
}
