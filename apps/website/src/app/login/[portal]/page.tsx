import { redirect } from 'next/navigation';
import { DASHBOARD_URL } from '@/lib/api';

/** Portal links on the website hand over to the dashboard's login screen. */
export default async function Login({ params }: { params: Promise<{ portal: string }> }) {
  const p = (await params).portal;
  redirect(`${DASHBOARD_URL}/login?portal=${['student', 'parent', 'staff'].includes(p) ? p : 'staff'}`);
}
