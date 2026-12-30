import { STAFF_ROLES, type Role } from '@yawar/shared';
import { ANALYTICS_READ_ROLES } from '@yawar/shared/analyticsAccess';
import { CAMPAIGN_READ_ROLES, CAMPAIGN_WRITE_ROLES } from '@yawar/shared/campaignsAccess';
import { REQUEST_READ_ROLES, REQUEST_WRITE_ROLES } from '@yawar/shared/distributionAccess';
import { DELIVERY_ROLES } from '@yawar/shared/notificationsAccess';
import { INVENTORY_READ_ROLES, STOCK_ROLES } from '@yawar/shared/inventoryAccess';
import { LEDGER_ROLES, TRACE_ROLES } from '@yawar/shared/traceabilityAccess';
import { lazy, Suspense, type ComponentType } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { Logo } from './brand/Logo';
import { SiteFooter } from './brand/SiteFooter';
import { AuthNotice } from './auth/AuthNotice';
import { useAuth } from './auth/context';
import { CALLBACK_PATH } from './auth/initTimeout';
import { RequireRole } from './auth/RequireRole';
import { readReturnTo } from './auth/returnTo';
import { Home } from './pages/Home';
import { Alert, Button, LoadingState, RouteErrorBoundary, ThemeToggle } from './ui';
import { quietLazy } from './ui/quietLazy';

/**
 * A route page loaded on demand so it never weighs on the main bundle. Each wrapper carries its own error boundary (a
 * failed chunk download must not blank the app) and loading state. Home stays eager: the landing page is the LCP.
 */
function lazyRoute<Name extends string>(load: () => Promise<Record<Name, ComponentType>>, name: Name) {
  const Page = lazy<ComponentType>(() => load().then((module) => ({ default: module[name] })));
  return function LazyRoute() {
    return (
      <RouteErrorBoundary>
        <Suspense fallback={<LoadingState />}>
          <Page />
        </Suspense>
      </RouteErrorBoundary>
    );
  };
}

const DesignSystem = lazyRoute(() => import('./pages/DesignSystem'), 'DesignSystem');
const SignUp = lazyRoute(() => import('./pages/SignUp'), 'SignUp');
const DonorHome = lazyRoute(() => import('./pages/DonorHome'), 'DonorHome');
const StaffDashboard = lazyRoute(() => import('./pages/dashboard/RoleDashboard'), 'StaffDashboard');
const DonorPoints = lazyRoute(() => import('./pages/DonorPoints'), 'DonorPoints');
const DonorAppointments = lazyRoute(() => import('./pages/DonorAppointments'), 'DonorAppointments');
const StaffPoints = lazyRoute(() => import('./pages/StaffPoints'), 'StaffPoints');
const StaffPointForm = lazyRoute(() => import('./pages/StaffPointForm'), 'StaffPointForm');
const StaffIntake = lazyRoute(() => import('./pages/StaffIntake'), 'StaffIntake');
const StaffBloodTypeCorrections = lazyRoute(() => import('./pages/StaffBloodTypeCorrections'), 'StaffBloodTypeCorrections');
const StaffColdChain = lazyRoute(() => import('./pages/StaffColdChain'), 'StaffColdChain');
const HospitalStock = lazyRoute(() => import('./pages/HospitalStock'), 'HospitalStock');
const StaffInventory = lazyRoute(() => import('./pages/StaffInventory'), 'StaffInventory');
const StaffUnits = lazyRoute(() => import('./pages/StaffUnits'), 'StaffUnits');
const StaffUnitDetail = lazyRoute(() => import('./pages/StaffUnitDetail'), 'StaffUnitDetail');
const StaffThresholds = lazyRoute(() => import('./pages/StaffThresholds'), 'StaffThresholds');
const StaffCampaigns = lazyRoute(() => import('./pages/StaffCampaigns'), 'StaffCampaigns');
const StaffCampaignForm = lazyRoute(() => import('./pages/StaffCampaignForm'), 'StaffCampaignForm');
const StaffCampaignDetail = lazyRoute(() => import('./pages/StaffCampaignDetail'), 'StaffCampaignDetail');
const StaffRequests = lazyRoute(() => import('./pages/StaffRequests'), 'StaffRequests');
const StaffRequestForm = lazyRoute(() => import('./pages/StaffRequestForm'), 'StaffRequestForm');
const StaffRequestDetail = lazyRoute(() => import('./pages/StaffRequestDetail'), 'StaffRequestDetail');
const StaffTraceability = lazyRoute(() => import('./pages/StaffTraceability'), 'StaffTraceability');
const StaffTraceUnit = lazyRoute(() => import('./pages/StaffTraceUnit'), 'StaffTraceUnit');
const StaffLedger = lazyRoute(() => import('./pages/StaffLedger'), 'StaffLedger');
const DonorInbox = lazyRoute(() => import('./pages/Inbox'), 'DonorInbox');
const StaffInbox = lazyRoute(() => import('./pages/Inbox'), 'StaffInbox');
const StaffDeliveries = lazyRoute(() => import('./pages/StaffDeliveries'), 'StaffDeliveries');
const DonorChannels = lazyRoute(() => import('./pages/DonorChannels'), 'DonorChannels');
const Unsubscribe = lazyRoute(() => import('./pages/Unsubscribe'), 'Unsubscribe');
const DonorProfile = lazyRoute(() => import('./pages/DonorProfile'), 'DonorProfile');
const DonorProfileEdit = lazyRoute(() => import('./pages/DonorProfileEdit'), 'DonorProfileEdit');
const DonorConsents = lazyRoute(() => import('./pages/DonorConsents'), 'DonorConsents');
const DonorExport = lazyRoute(() => import('./pages/DonorExport'), 'DonorExport');
const DonorDeleteAccount = lazyRoute(() => import('./pages/DonorDeleteAccount'), 'DonorDeleteAccount');
const StaffAnalytics = lazyRoute(() => import('./pages/StaffAnalytics'), 'StaffAnalytics');
const StaffForecast = lazyRoute(() => import('./pages/StaffForecast'), 'StaffForecast');
const StaffReports = lazyRoute(() => import('./pages/StaffReports'), 'StaffReports');

/** The bell and its client are never part of the first load: they arrive once there is a session. */
const Bell = quietLazy(() => import('./pages/notifications/Bell'));

/** Who may create, edit and close donation points (POST and PUT /api/v1/donation-points). */
const POINT_MANAGER_ROLES: readonly Role[] = ['recruitment', 'administrator'];

/** Who may read the intake list and record a donation: the API answers 403 to every role but recruitment, administrator included. */
const INTAKE_ROLES: readonly Role[] = ['recruitment'];

/** Who reads the refrigerators and their temperatures (HU-14): logistics staff. No story gives it to another role. */
const COLD_CHAIN_ROLES: readonly Role[] = ['logistics'];

export function App() {
  const { state, login, logout } = useAuth();

  return (
    <>
      <header>
        <nav aria-label="Principal">
          <Link className="brand" to="/" aria-label="Yawar, inicio">
            <Logo />
          </Link>
          {/* Same-size empty boxes while the session is checked, so the controls do not push the theme selector around. */}
          {state.status === 'loading' && (
            <>
              <span className="push header-placeholder header-placeholder--link" aria-hidden="true" />
              <span className="header-placeholder header-placeholder--button" aria-hidden="true" />
            </>
          )}
          {state.status === 'authenticated' && (
            <>
              <span className="who">{state.session.name}</span>
              <Suspense fallback={<span className="header-placeholder header-placeholder--icon" aria-hidden="true" />}>
                <Bell staff={STAFF_ROLES.some((role) => state.session.roles.includes(role))} />
              </Suspense>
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
        {/*
          Only the pages that need the session wait for it (RequireRole, /signup and /callback, which must not leave before
          keycloak-js reads the login response from the URL). The others render at once: a slow or unreachable Keycloak never
          keeps the landing page waiting (AuthProvider bounds the wait and falls back to anonymous).
        */}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path={CALLBACK_PATH} element={<CallbackReturn />} />
          <Route path="/design-system" element={<DesignSystem />} />
          <Route path="/signup" element={<SignUpEntry />} />
          {/* The link of a campaign invitation: public, outside RequireRole, so it neither waits for the session nor starts a sign-in. */}
          <Route path="/unsubscribe" element={<Unsubscribe />} />
          <Route
            path="/donor"
            element={
              <RequireRole allowed={['donor']}>
                <DonorHome />
              </RequireRole>
            }
          />
          {/* HU-06: the API lets any signed-in user read the points, so staff roles may open the screen too. */}
          <Route
            path="/donor/points"
            element={
              <RequireRole allowed={['donor', ...STAFF_ROLES]}>
                <DonorPoints />
              </RequireRole>
            }
          />
          {/* HU-07, HU-08: the appointments are the donor's own; the API answers 403 to any other role. */}
          <Route
            path="/donor/appointments"
            element={
              <RequireRole allowed={['donor']}>
                <DonorAppointments />
              </RequireRole>
            }
          />
          {/* ms-notifications: the messages of the caller; the service decides whose they are. */}
          <Route
            path="/donor/notifications"
            element={
              <RequireRole allowed={['donor']}>
                <DonorInbox />
              </RequireRole>
            }
          />
          <Route
            path="/donor/notifications/settings"
            element={
              <RequireRole allowed={['donor']}>
                <DonorChannels />
              </RequireRole>
            }
          />
          <Route
            path="/staff/notifications"
            element={
              <RequireRole allowed={STAFF_ROLES}>
                <StaffInbox />
              </RequireRole>
            }
          />
          <Route
            path="/staff/notifications/deliveries"
            element={
              <RequireRole allowed={DELIVERY_ROLES}>
                <StaffDeliveries />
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
                <StaffDashboard />
              </RequireRole>
            }
          />
          {/* HU-10: the API lets recruitment and administrator create, edit and close the donation points. */}
          <Route
            path="/staff/points"
            element={
              <RequireRole allowed={POINT_MANAGER_ROLES}>
                <StaffPoints />
              </RequireRole>
            }
          />
          <Route
            path="/staff/points/new"
            element={
              <RequireRole allowed={POINT_MANAGER_ROLES}>
                <StaffPointForm />
              </RequireRole>
            }
          />
          <Route
            path="/staff/points/:id/edit"
            element={
              <RequireRole allowed={POINT_MANAGER_ROLES}>
                <StaffPointForm />
              </RequireRole>
            }
          />
          {/* HU-11: only recruitment staff receive the donors of a point and record their donation. */}
          <Route
            path="/staff/intake"
            element={
              <RequireRole allowed={INTAKE_ROLES}>
                <StaffIntake />
              </RequireRole>
            }
          />
          {/* YAW-431: only recruitment staff confirm or correct the blood type of a donor. */}
          <Route
            path="/staff/blood-type-corrections"
            element={
              <RequireRole allowed={INTAKE_ROLES}>
                <StaffBloodTypeCorrections />
              </RequireRole>
            }
          />
          {/* HU-14, HU-16: only logistics staff watch the temperatures of the refrigerators. */}
          <Route
            path="/staff/cold-chain"
            element={
              <RequireRole allowed={COLD_CHAIN_ROLES}>
                <StaffColdChain />
              </RequireRole>
            }
          />
          {/* ms-inventory: the aggregated stock is also for hospitals; units, summary and thresholds are not. */}
          <Route
            path="/staff/stock"
            element={
              <RequireRole allowed={STOCK_ROLES}>
                <HospitalStock />
              </RequireRole>
            }
          />
          <Route
            path="/staff/inventory"
            element={
              <RequireRole allowed={INVENTORY_READ_ROLES}>
                <StaffInventory />
              </RequireRole>
            }
          />
          <Route
            path="/staff/inventory/units"
            element={
              <RequireRole allowed={INVENTORY_READ_ROLES}>
                <StaffUnits />
              </RequireRole>
            }
          />
          <Route
            path="/staff/inventory/units/:id"
            element={
              <RequireRole allowed={INVENTORY_READ_ROLES}>
                <StaffUnitDetail />
              </RequireRole>
            }
          />
          <Route
            path="/staff/inventory/thresholds"
            element={
              <RequireRole allowed={INVENTORY_READ_ROLES}>
                <StaffThresholds />
              </RequireRole>
            }
          />
          {/* HU-21, HU-40: a hospital reads and creates its own requests, logistics every one; administration and audit only read. */}
          <Route
            path="/staff/requests"
            element={
              <RequireRole allowed={REQUEST_READ_ROLES}>
                <StaffRequests />
              </RequireRole>
            }
          />
          <Route
            path="/staff/requests/new"
            element={
              <RequireRole allowed={REQUEST_WRITE_ROLES}>
                <StaffRequestForm />
              </RequireRole>
            }
          />
          <Route
            path="/staff/requests/:id"
            element={
              <RequireRole allowed={REQUEST_READ_ROLES}>
                <StaffRequestDetail />
              </RequireRole>
            }
          />
          {/* HU-38: the chain of a unit, from the donation to the hospital. */}
          <Route
            path="/staff/traceability"
            element={
              <RequireRole allowed={TRACE_ROLES}>
                <StaffTraceability />
              </RequireRole>
            }
          />
          <Route
            path="/staff/traceability/units/:id"
            element={
              <RequireRole allowed={TRACE_ROLES}>
                <StaffTraceUnit />
              </RequireRole>
            }
          />
          <Route
            path="/staff/traceability/events"
            element={
              <RequireRole allowed={LEDGER_ROLES}>
                <StaffLedger />
              </RequireRole>
            }
          />
          {/* HU-23, ms-campaigns: recruitment and administration create and launch; audit only reads. */}
          <Route
            path="/staff/campaigns"
            element={
              <RequireRole allowed={CAMPAIGN_READ_ROLES}>
                <StaffCampaigns />
              </RequireRole>
            }
          />
          <Route
            path="/staff/campaigns/new"
            element={
              <RequireRole allowed={CAMPAIGN_WRITE_ROLES}>
                <StaffCampaignForm />
              </RequireRole>
            }
          />
          <Route
            path="/staff/campaigns/:id"
            element={
              <RequireRole allowed={CAMPAIGN_READ_ROLES}>
                <StaffCampaignDetail />
              </RequireRole>
            }
          />
          {/* ms-analytics: recruitment, logistics, administration and audit read the indicators. */}
          <Route
            path="/staff/analytics"
            element={
              <RequireRole allowed={ANALYTICS_READ_ROLES}>
                <StaffAnalytics />
              </RequireRole>
            }
          />
          <Route
            path="/staff/analytics/forecast"
            element={
              <RequireRole allowed={ANALYTICS_READ_ROLES}>
                <StaffForecast />
              </RequireRole>
            }
          />
          <Route
            path="/staff/analytics/reports"
            element={
              <RequireRole allowed={ANALYTICS_READ_ROLES}>
                <StaffReports />
              </RequireRole>
            }
          />
          <Route path="*" element={<h1>Página no encontrada</h1>} />
        </Routes>
      </main>
      <SiteFooter />
      <AuthNotice />
    </>
  );
}

/**
 * Sign-up is for visitors. A signed-in user is sent away, so the form must not flash for them while the session is still
 * being checked: a neutral loading state stands in until the answer is known, then the form or the redirect.
 */
function SignUpEntry() {
  const { state } = useAuth();

  if (state.status === 'loading') return <LoadingState />;
  return state.status === 'authenticated' ? <Navigate to="/" replace /> : <SignUp />;
}

/**
 * The page Keycloak sends the browser back to after the sign-in form. It leaves for the page the user asked for as soon as
 * the session is known. The wait here is longer than anywhere else (CALLBACK_INIT_TIMEOUT_MS, chosen in main.tsx): the
 * authorization code is being exchanged for tokens, and giving up too soon would drop a login that is about to work. If even
 * that is not enough it says so, with a way forward; a session that arrives later is still adopted and followed.
 */
function CallbackReturn() {
  const { state, login } = useAuth();

  if (state.status === 'loading') return <LoadingState />;

  if (state.status === 'anonymous' && state.unavailable) {
    return (
      <Alert tone="danger" title="No pudimos completar tu inicio de sesión.">
        <p>
          {state.unavailable === 'timeout'
            ? 'El servicio de acceso tardó demasiado en responder.'
            : 'No pudimos completar el inicio de sesión.'}{' '}
          Puedes reintentar o ingresar de nuevo.
        </p>
        <div className="auth-callback-actions">
          <Button onClick={() => window.location.reload()}>Reintentar</Button>
          <Button variant="secondary" onClick={() => void login(readReturnTo())}>
            Ingresar de nuevo
          </Button>
        </div>
      </Alert>
    );
  }
  return <Navigate to={readReturnTo()} replace />;
}
