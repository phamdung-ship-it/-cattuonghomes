import { LoginForm } from '@home/ui';

const BRAND = {
  photos: [
    { src: '/login-1.jpg', caption: 'Cát Tường TNT' },
    { src: '/login-2.jpg', caption: 'Cát Tường Eco' },
    { src: '/login-3.jpg', caption: 'Thống Nhất Smart City' },
  ],
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <LoginForm appName="ERP Khối Home" brand={BRAND} next={(await searchParams).next ?? '/'} />;
}
