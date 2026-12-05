import { LifeScreen } from '../life-screen';

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  return <LifeScreen code={(await params).code} />;
}
