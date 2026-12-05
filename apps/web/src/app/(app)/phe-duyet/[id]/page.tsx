import { RequestScreen } from './request-screen';

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  return <RequestScreen id={(await params).id} />;
}
