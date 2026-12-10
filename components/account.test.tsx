// Auth-facing components and hooks: sign-in, profile menu, useUser, useMediaQuery.
import { describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTheme } from 'next-themes';
import LoginButton from './LoginButton';
import Profile from './Profile';
import { ThemeProvider } from './ThemeProvider';
import { useUser } from '@/lib/supabase/useUser';
import { MOBILE_QUERY, useIsMobile, useMediaQuery } from '@/hooks/use-media-query';
import { navigation } from '@/test/next';
import { mockBrowserSupabase, setMobile } from '@/test/ui';

vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('next-themes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next-themes')>()),
  useTheme: vi.fn(() => ({ theme: 'light', setTheme: vi.fn() })),
}));

describe('LoginButton', () => {
  it('emails a magic link that returns to /auth/confirm', async () => {
    const user = userEvent.setup();
    const sb = mockBrowserSupabase(null);
    render(<LoginButton />);

    await user.type(screen.getByPlaceholderText('you@example.com'), 'me@test.local');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    expect(sb.client.auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'me@test.local',
      options: { emailRedirectTo: 'http://localhost:3000/auth/confirm?next=/dashboard' },
    });
    expect(await screen.findByText('Check your email for a sign-in link.')).toBeInTheDocument();
  });

  it('shows the error when sending fails', async () => {
    const user = userEvent.setup();
    const sb = mockBrowserSupabase(null);
    sb.client.auth.signInWithOtp.mockResolvedValue({ error: { message: 'Signups not allowed' } } as never);
    render(<LoginButton />);

    await user.type(screen.getByPlaceholderText('you@example.com'), 'me@test.local');
    await user.click(screen.getByRole('button'));

    expect(await screen.findByText('Signups not allowed')).toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveTextContent('Email me a sign-in link');
  });
});

describe('useUser', () => {
  it('loads the current user and follows auth changes', async () => {
    const sb = mockBrowserSupabase({ id: 'u1' });
    const { result, unmount } = renderHook(() => useUser());
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current).toEqual({ user: { id: 'u1' }, loading: false }));

    const onChange = sb.client.auth.onAuthStateChange.mock.calls[0][0];
    act(() => onChange('SIGNED_OUT', null));
    expect(result.current.user).toBeNull();
    act(() => onChange('SIGNED_IN', { user: { id: 'u2' } }));
    expect(result.current.user).toEqual({ id: 'u2' });

    unmount();
    const { subscription } = sb.client.auth.onAuthStateChange.mock.results[0].value.data;
    expect(subscription.unsubscribe).toHaveBeenCalled();
  });
});

describe('Profile', () => {
  it('renders nothing when signed out', async () => {
    mockBrowserSupabase(null);
    const { container } = render(<Profile />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('shows the display name, switches theme and logs out', async () => {
    const user = userEvent.setup();
    const setTheme = vi.fn();
    vi.mocked(useTheme).mockReturnValue({ theme: 'light', setTheme } as never);
    const sb = mockBrowserSupabase({ id: 'u1', email: 'alice@test.local' });
    sb.respond('profiles', { data: { display_name: 'Alice', avatar_url: null } });
    render(<Profile />);

    await waitFor(() => expect(screen.getByText('A')).toBeInTheDocument());
    await user.click(screen.getByRole('button'));
    expect(await screen.findByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('alice@test.local')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Toggle theme' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Dark' }));
    expect(setTheme).toHaveBeenCalledWith('dark');

    await user.click(screen.getByRole('button', { name: 'Toggle theme' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Light' }));
    await user.click(screen.getByRole('button', { name: 'Toggle theme' }));
    await user.click(await screen.findByRole('menuitem', { name: 'System' }));
    expect(setTheme.mock.calls.map(c => c[0])).toEqual(['dark', 'light', 'system']);

    await user.click(screen.getByRole('button', { name: 'Log out' }));
    expect(sb.client.auth.signOut).toHaveBeenCalled();
    expect(navigation.router.push).toHaveBeenCalledWith('/');
    expect(navigation.router.refresh).toHaveBeenCalled();
  });

  it('falls back to the email when there is no profile', async () => {
    const sb = mockBrowserSupabase({ id: 'u1', email: 'zed@test.local' });
    sb.respond('profiles', { data: null });
    render(<Profile />);
    expect(await screen.findByText('Z')).toBeInTheDocument();
  });

  it("doesn't show the previous user's profile after switching accounts", async () => {
    const sb = mockBrowserSupabase({ id: 'u1', email: 'alice@test.local' });
    sb.respond('profiles', { data: { display_name: 'Alice', avatar_url: null } });
    render(<Profile />);
    expect(await screen.findByText('A')).toBeInTheDocument();

    const onChange = sb.client.auth.onAuthStateChange.mock.calls[0][0];
    act(() => onChange('SIGNED_IN', { user: { id: 'u2', email: 'bob@test.local' } }));

    expect(screen.getByText('B')).toBeInTheDocument();
    expect(screen.queryByText('A')).not.toBeInTheDocument();
  });

  it('falls back to U with no name or email', async () => {
    mockBrowserSupabase({ id: 'u1' });
    render(<Profile />);
    expect(await screen.findByText('U')).toBeInTheDocument();
  });
});

describe('ThemeProvider', () => {
  it('renders its children', () => {
    render(<ThemeProvider attribute="class"><p>child</p></ThemeProvider>);
    expect(screen.getByText('child')).toBeInTheDocument();
  });
});

describe('useMediaQuery', () => {
  it('reports the media query and subscribes to changes', () => {
    setMobile(true);
    const add = vi.fn();
    const remove = vi.fn();
    const real = window.matchMedia;
    window.matchMedia = vi.fn((q: string) => ({ ...real(q), addEventListener: add, removeEventListener: remove })) as never;

    const { result, unmount } = renderHook(() => useMediaQuery(MOBILE_QUERY));
    expect(result.current).toBe(true);
    expect(add).toHaveBeenCalledWith('change', expect.any(Function));
    unmount();
    expect(remove).toHaveBeenCalledWith('change', expect.any(Function));

    window.matchMedia = real;
  });

  it('useIsMobile tracks the md breakpoint', () => {
    expect(renderHook(() => useIsMobile()).result.current).toBe(false);
  });
});
