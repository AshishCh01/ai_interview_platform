import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AppShell } from '@/components/layout/AppShell';
import { PageSkeleton } from '@/components/shared';

export default function ProtectedRoute({ children, withShell = false, pageTitle = undefined }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <PageSkeleton />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (withShell) {
    return <AppShell pageTitle={pageTitle}>{children}</AppShell>;
  }
  return children;
}
