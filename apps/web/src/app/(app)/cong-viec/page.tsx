import { redirect } from 'next/navigation';

/** Old path of «Công việc của tôi» from when it sat in Quản lý vận hành; bookmarks and bells still point here. */
export default function Page() {
  redirect('/nhiem-vu');
}
