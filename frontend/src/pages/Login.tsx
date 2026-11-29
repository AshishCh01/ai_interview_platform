import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiPost, authFetch, setTokens, clearTokens } from '@/services/api';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';

export default function Login() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, authError, clearAuthError } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const reason = searchParams.get('reason');
    const oauthErr = searchParams.get('error');
    if (reason === 'session_expired') {
      setError('Your session expired. Please sign in again.');
      setSearchParams({}, { replace: true });
    } else if (oauthErr) {
      setError(
        oauthErr === 'access_denied'
          ? 'Google sign-in was cancelled.'
          : `Authentication error: ${oauthErr}`,
      );
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (authError) {
      setError(authError);
      clearAuthError();
    }
  }, [authError, clearAuthError]);

  const validate = () => {
    const next: { email?: string; password?: string } = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) next.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) next.email = 'Enter a valid email address.';
    if (!password) next.password = 'Password is required.';
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!validate()) return;

    setLoading(true);
    try {
      const data = await apiPost('/auth/login', {
        email: email.trim(),
        password,
      });
      setTokens(data.access_token, data.refresh_token);
      const meRes = await authFetch('/users/me');
      if (!meRes.ok) {
        clearTokens();
        throw new Error('Could not load user profile after sign-in.');
      }
      const me = await meRes.json();
      login(data.access_token, data.refresh_token, me);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in. Please try again.');
      setLoading(false);
    }
  };

  const fillDemo = () => {
    setEmail('demo@intellicode.ai');
    setPassword('demo1234');
    setFieldErrors({});
    setError('');
  };

  return (
    <AuthLayout
      title="Sign in to ProbeAI"
      description="Enter your email and password to open your workspace."
      footer={
        <>
          Don&apos;t have an account?{' '}
          <Link to="/register" className="text-primary font-medium hover:underline">
            Create one
          </Link>
        </>
      }
    >
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive-subtle px-3.5 py-2.5 text-xs text-foreground"
        >
          <AlertCircle className="size-4 text-destructive shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="login-email">Email</Label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            autoFocus
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
            }}
            aria-invalid={Boolean(fieldErrors.email)}
          />
          {fieldErrors.email && (
            <p className="text-xs text-destructive">{fieldErrors.email}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="login-password">Password</Label>
          <div className="relative">
            <Input
              id="login-password"
              type={showPass ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              className="pr-9"
            />
            <button
              type="button"
              onClick={() => setShowPass((s) => !s)}
              aria-label={showPass ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
            >
              {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          {fieldErrors.password && (
            <p className="text-xs text-destructive">{fieldErrors.password}</p>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={loading}>
          {loading && <Loader2 className="size-4 animate-spin" />}
          {loading ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      {/* Clearly labeled local demo account */}
      <div className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <p className="font-medium text-foreground">Seeded demo account</p>
          <p className="text-muted-foreground font-mono truncate">demo@intellicode.ai</p>
        </div>
        <Button type="button" variant="outline" size="xs" onClick={fillDemo}>
          Use demo
        </Button>
      </div>

      <div className="relative flex items-center justify-center">
        <Separator />
        <span className="bg-card px-2.5 text-[11px] uppercase tracking-wider text-muted-foreground absolute">
          Or
        </span>
      </div>

      <GoogleButton />
    </AuthLayout>
  );
}
