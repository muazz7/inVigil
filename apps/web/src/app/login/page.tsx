import { Suspense } from 'react';
import { LoginForm } from './login-form';

export const metadata = { title: 'Sign in — Invigil' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-muted p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">Invigil</h1>
          <p className="mt-1 text-sm text-ink-500">Secure lab assessment</p>
        </div>

        <div className="rounded-card border border-border bg-surface p-6 shadow-sm">
          <Suspense>
            <LoginForm next={next ?? '/dashboard'} />
          </Suspense>
        </div>

        <p className="mt-6 text-center text-xs text-ink-400">
          Trouble signing in? Speak to your invigilator — do not leave the room.
        </p>
      </div>
    </main>
  );
}
