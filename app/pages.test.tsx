// Server-rendered pages (auth gates) and the PWA manifest.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { redirect } from 'next/navigation';
import { mockServerSupabase } from '@/test/route';
import Home from './page';
import SettingsPage from './dashboard/settings/page';
import manifest from './manifest';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('./dashboard/settings/SettingsForm', () => ({ default: () => <p>settings form</p> }));

const home = (error?: string) => Home({ searchParams: Promise.resolve(error ? { error } : {}) });

describe('Home (/)', () => {
  it('sends signed-in users to the dashboard', async () => {
    mockServerSupabase();
    await expect(home()).rejects.toThrow('NEXT_REDIRECT:/dashboard');
  });

  it('shows the sign-in form to signed-out users', async () => {
    mockServerSupabase(null);
    render(await home());
    expect(screen.getByText('Please Sign In')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeInTheDocument();
  });

  it('explains a failed sign-in', async () => {
    mockServerSupabase(null);
    const { unmount } = render(await home('auth'));
    expect(screen.getByText('Sign-in failed. Please try again.')).toBeInTheDocument();
    unmount();

    render(await home('Email link is invalid or has expired'));
    expect(screen.getByText('Email link is invalid or has expired')).toBeInTheDocument();
  });
});

describe('SettingsPage (/dashboard/settings)', () => {
  it('sends signed-out users to sign-in', async () => {
    mockServerSupabase(null);
    await expect(SettingsPage()).rejects.toThrow('NEXT_REDIRECT:/');
  });

  it('sends non-commissioners back to the dashboard', async () => {
    mockServerSupabase().respond('profiles', { data: { role: 'manager' } });
    await expect(SettingsPage()).rejects.toThrow('NEXT_REDIRECT:/dashboard');
    expect(redirect).toHaveBeenCalledWith('/dashboard');
  });

  it('renders the form for the commissioner', async () => {
    mockServerSupabase().respond('profiles', { data: { role: 'commissioner' } });
    render(await SettingsPage());
    expect(screen.getByText('settings form')).toBeInTheDocument();
  });
});

describe('manifest', () => {
  it('describes the installable app', () => {
    expect(manifest()).toMatchObject({ short_name: 'BCFL Draft', start_url: '/', display: 'standalone' });
  });
});
