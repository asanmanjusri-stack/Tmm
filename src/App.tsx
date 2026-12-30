import { useCallback, useEffect, useState } from 'react';
import { apiRequest, setAuthToken, setOnUnauthorized } from './lib/api';
import { LandingPage, type LandingTarget } from './components/LandingPage';
import { AuthPages, type AuthViewMode } from './components/AuthPages';
import { InvestigatorDashboard } from './components/investigator/InvestigatorDashboard';
import { AdminDashboard } from './components/admin/AdminDashboard';
import type { AuthStatus, UserProfile } from './types';

type AppRoute =
  | 'landing'
  | 'investigator-login'
  | 'investigator-register'
  | 'forgot-password'
  | 'reset-new-password'
  | 'admin-login'
  | 'dashboard'
  | 'admin';

function readResetTokenFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  return (params.get('token') || '').trim();
}

function parseRouteFromLocation(pathname: string, search: string): AppRoute {
  if (pathname.startsWith('/admin/login')) return 'admin-login';
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/dashboard')) return 'dashboard';
  if (pathname.startsWith('/register')) return 'investigator-register';
  if (pathname.startsWith('/login')) return 'investigator-login';
  if (pathname.startsWith('/reset-password')) {
    return readResetTokenFromSearch(search) ? 'reset-new-password' : 'forgot-password';
  }
  return 'landing';
}

function pathForRoute(route: AppRoute): string {
  switch (route) {
    case 'investigator-login':
      return '/login';
    case 'investigator-register':
      return '/register';
    case 'forgot-password':
    case 'reset-new-password':
      return '/reset-password';
    case 'admin-login':
      return '/admin/login';
    case 'dashboard':
      return '/dashboard';
    case 'admin':
      return '/admin';
    default:
      return '/';
  }
}

export default function App() {
  const [resetTokenFromUrl, setResetTokenFromUrl] = useState<string>(() =>
    readResetTokenFromSearch(window.location.search),
  );
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRouteFromLocation(window.location.pathname, window.location.search),
  );
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);

  // Remove reset token from the browser URL bar after capturing it in memory
  useEffect(() => {
    if (window.location.pathname.startsWith('/reset-password') && window.location.search) {
      window.history.replaceState(null, '', '/reset-password');
    }
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    if (next !== 'reset-new-password') {
      setResetTokenFromUrl('');
    }
    setRoute(next);
    const targetPath = pathForRoute(next);
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<AuthStatus>('/api/auth/status');
      setAuthStatus(status);
    } catch {
      // leave defaults
    }
  }, []);

  useEffect(() => {
    void loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthToken(null);
      setUser(null);
      navigate('investigator-login');
    });
    return () => setOnUnauthorized(null);
  }, [navigate]);

  useEffect(() => {
    const onPopState = () => {
      const token = readResetTokenFromSearch(window.location.search);
      if (token) setResetTokenFromUrl(token);
      setRoute(parseRouteFromLocation(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleAuthenticated = (token: string, profile: UserProfile) => {
    setAuthToken(token);
    setUser(profile);
    if (profile.role === 'admin') {
      navigate('admin');
    } else {
      navigate('dashboard');
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear local session regardless
    }
    const wasAdmin = user?.role === 'admin';
    setAuthToken(null);
    setUser(null);
    navigate(wasAdmin ? 'admin-login' : 'landing');
  };

  const handleLandingNavigate = (target: LandingTarget) => {
    navigate(target);
  };

  // Enforce strict role separation on direct URL visits
  if (route === 'admin') {
    if (!user) {
      return (
        <AuthPages
          mode="admin-login"
          authStatus={authStatus}
          onModeChange={(m: AuthViewMode) => navigate(m)}
          onBackHome={() => navigate('landing')}
          onAuthenticated={handleAuthenticated}
          onRefreshAuthStatus={() => void loadAuthStatus()}
        />
      );
    }
    if (user.role !== 'admin') {
      return (
        <InvestigatorDashboard
          user={user}
          maxFileSizeMb={authStatus?.maxFileSizeMb || 50}
          onUserUpdated={setUser}
          onLogout={() => void handleLogout()}
        />
      );
    }
    return (
      <AdminDashboard
        user={user}
        onSettingsUpdated={() => void loadAuthStatus()}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (route === 'dashboard') {
    if (!user) {
      return (
        <AuthPages
          mode="investigator-login"
          authStatus={authStatus}
          onModeChange={(m: AuthViewMode) => navigate(m)}
          onBackHome={() => navigate('landing')}
          onAuthenticated={handleAuthenticated}
          onRefreshAuthStatus={() => void loadAuthStatus()}
        />
      );
    }
    if (user.role === 'admin') {
      return (
        <AdminDashboard
          user={user}
          onSettingsUpdated={() => void loadAuthStatus()}
          onLogout={() => void handleLogout()}
        />
      );
    }
    return (
      <InvestigatorDashboard
        user={user}
        maxFileSizeMb={authStatus?.maxFileSizeMb || 50}
        onUserUpdated={setUser}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (
    route === 'investigator-login' ||
    route === 'investigator-register' ||
    route === 'forgot-password' ||
    route === 'reset-new-password' ||
    route === 'admin-login'
  ) {
    return (
      <AuthPages
        mode={route}
        authStatus={authStatus}
        initialResetToken={resetTokenFromUrl}
        onModeChange={(m: AuthViewMode) => navigate(m)}
        onBackHome={() => navigate('landing')}
        onAuthenticated={handleAuthenticated}
        onRefreshAuthStatus={() => void loadAuthStatus()}
      />
    );
  }

  return <LandingPage onNavigate={handleLandingNavigate} />;
}
