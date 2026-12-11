import { STAFF_ROLES } from '@yawar/shared';
import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { useAuth } from './auth/context';
import { RequireRole } from './auth/RequireRole';
import { readReturnTo } from './auth/returnTo';
import { DonorConsents } from './pages/DonorConsents';
import { DonorDeleteAccount } from './pages/DonorDeleteAccount';
import { DonorExport } from './pages/DonorExport';
import { DonorHome } from './pages/DonorHome';
import { DonorProfile } from './pages/DonorProfile';
import { DonorProfileEdit } from './pages/DonorProfileEdit';
import { Home } from './pages/Home';
import { SignUp } from './pages/SignUp';
import { LoadingState, RouteErrorBoundary, ThemeToggle } from './ui';

// Internal page, loaded on demand so it never weighs on the main bundle.
const DesignSystem = lazy(() => import('./pages/DesignSystem').then((module) => ({ default: module.DesignSystem })));

export function App() {
  const { state, login, logout } = useAuth();

  return (
    <>
      <header>
        <nav aria-label="Principal">
          <Link className="brand" to="/" aria-label="Yawar, inicio">
            <svg viewBox="0 0 18 24" aria-hidden="true" focusable="false">
              <path d="M9 0C9 0 0 10.5 0 15.5a9 9 0 0 0 18 0C18 10.5 9 0 9 0Z" />
            </svg>
            Yawar
          </Link>
          {state.status === 'authenticated' && (
            <>
              <span className="who">{state.session.name}</span>
              <button type="button" className="secondary" onClick={() => void logout()}>
                Cerrar sesión
              </button>
            </>
          )}
          {state.status === 'anonymous' && (
            <>
              <Link className="push" to="/signup">
                Crear cuenta
              </Link>
              <button type="button" className="secondary" onClick={() => void login('/')}>
                Iniciar sesión
              </button>
            </>
          )}
          <ThemeToggle />
        </nav>
      </header>
      <main>
        {state.status === 'loading' && <p role="status">Cargando…</p>}
        {state.status === 'error' && (
          <div role="alert">
            <p>No pudimos conectar con el servicio de acceso.</p>
            <button type="button" onClick={() => window.location.reload()}>
              Reintentar
            </button>
          </div>
        )}
        {/* Routes wait for Keycloak, which reads the login response from the URL. */}
        {(state.status === 'anonymous' || state.status === 'authenticated') && (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/callback" element={<Navigate to={readReturnTo()} replace />} />
            <Route
              path="/design-system"
              element={
                <RouteErrorBoundary>
                  <Suspense fallback={<LoadingState />}>
                    <DesignSystem />
                  </Suspense>
                </RouteErrorBoundary>
              }
            />
            <Route
              path="/signup"
              element={state.status === 'anonymous' ? <SignUp /> : <Navigate to="/" replace />}
            />
            <Route
              path="/donor"
              element={
                <RequireRole allowed={['donor']}>
                  <DonorHome />
                </RequireRole>
              }
            />
            <Route
              path="/donor/profile"
              element={
                <RequireRole allowed={['donor']}>
                  <DonorProfile />
                </RequireRole>
              }
            />
            <Route
              path="/donor/profile/edit"
              element={
                <RequireRole allowed={['donor']}>
                  <DonorProfileEdit />
                </RequireRole>
              }
            />
            <Route
              path="/donor/consents"
              element={
                <RequireRole allowed={['donor']}>
                  <DonorConsents />
                </RequireRole>
              }
            />
            <Route
              path="/donor/export"
              element={
                <RequireRole allowed={['donor']}>
                  <DonorExport />
                </RequireRole>
              }
            />
            <Route
              path="/donor/delete-account"
              element={
                <RequireRole allowed={['donor']}>
                  <DonorDeleteAccount />
                </RequireRole>
              }
            />
            <Route
              path="/staff"
              element={
                <RequireRole allowed={STAFF_ROLES}>
                  <h1>Portal del personal</h1>
                </RequireRole>
              }
            />
            <Route path="*" element={<h1>Página no encontrada</h1>} />
          </Routes>
        )}
      </main>
    </>
  );
}
