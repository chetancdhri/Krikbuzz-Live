'use client';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AdminDashboard } from '@/components/AdminDashboard';
import { EmptyState } from '@/components/ui';
import { useAuth } from '@/lib/store';

export default function AdminPage() {
  const { user } = useAuth();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="skeleton h-96 rounded-3xl" />;
  // UI gate only for UX; every admin API call is authorised server-side.
  if (!user || user.role !== 'admin')
    return (
      <div className="panel mx-auto max-w-lg">
        <EmptyState icon={<ShieldAlert className="h-6 w-6 text-danger" />} title="Admins only" message="You need an admin account to view this page." action={<Link href="/login?next=/admin" className="btn-primary mt-3">Log in as admin</Link>} />
      </div>
    );
  return <AdminDashboard />;
}
