import { redirect } from 'next/navigation';
import { ApiClientError, overview } from '@/lib/api-client';
import { getAccessToken, getCurrentUser } from '@/lib/session';
import { logoutAction } from '../login/actions';

export const metadata = { title: 'Dashboard — Invigil' };

const ROLE_LABEL: Record<string, string> = {
  ADMIN: 'Administrator',
  TEACHER: 'Teacher',
  INVIGILATOR: 'Invigilator',
  STUDENT: 'Student',
};

export default async function DashboardPage() {
  const [token, user] = await Promise.all([getAccessToken(), getCurrentUser()]);
  if (!token || !user) redirect('/login');

  let data;
  try {
    data = await overview(token);
  } catch (err) {
    // An expired access token is the ordinary case here, not an error state.
    if (err instanceof ApiClientError && err.status === 401) redirect('/login');
    throw err;
  }

  return (
    <main className="mx-auto max-w-4xl p-6">
      <header className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{user.name}</h1>
          <p className="text-sm text-ink-500">
            {ROLE_LABEL[user.role] ?? user.role}
            {user.rollNumber ? ` · ${user.rollNumber}` : ''}
          </p>
        </div>
        <form action={logoutAction}>
          <button
            type="submit"
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-muted"
          >
            Sign out
          </button>
        </form>
      </header>

      <p className="mb-6 text-sm text-ink-600">{data.headline}</p>

      <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.stats.map((stat) => (
          <div key={stat.label} className="rounded-card border border-border bg-surface p-4">
            <p className="text-xs uppercase tracking-wide text-ink-400">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </section>

      <p className="mt-10 text-xs text-ink-400">
        Phase 0 skeleton. Course and exam management arrive in Phase 2; the proctoring dashboard and
        Session Activity Report in Phase 4.
      </p>
    </main>
  );
}
