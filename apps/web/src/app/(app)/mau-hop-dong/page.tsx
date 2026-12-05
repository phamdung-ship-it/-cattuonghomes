import { redirect } from 'next/navigation';

/** The sales templates are group A of Pháp chế's library (LG-01). */
export default function Page() {
  redirect('/thu-vien-mau?group=A');
}
