import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RequireAdmin } from './components/auth/RequireAdmin';
import { AdminLayout } from './components/layout/AdminLayout';
import { AdminAuthProvider } from './lib/AdminAuthContext';
import { NotificationProvider } from './lib/NotificationContext';
import type { AdminAuthApi } from './lib/auth';
import { adminNavGroups } from './navigation';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const BranchesPage = lazy(() => import('./pages/BranchesPage'));
const TrainersPage = lazy(() => import('./pages/TrainersPage'));
const TrainerAvailabilityPage = lazy(() => import('./pages/TrainerAvailabilityPage'));
const TrainerAssignmentsPage = lazy(() => import('./pages/TrainerAssignmentsPage'));
const TrainerSchedulePage = lazy(() => import('./pages/TrainerSchedulePage'));
const PlansPage = lazy(() => import('./pages/PlansPage'));
const MembersPage = lazy(() => import('./pages/MembersPage'));
const AttendancePage = lazy(() => import('./pages/AttendancePage'));
const AttendanceScannerPage = lazy(() => import('./pages/AttendanceScannerPage'));
const SubscriptionsPage = lazy(() => import('./pages/SubscriptionsPage'));
const PaymentsPage = lazy(() => import('./pages/PaymentsPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const ModulePage = lazy(() => import('./pages/ModulePage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const AdminLoginPage = lazy(() => import('./pages/AdminLoginPage'));

const moduleScreens = adminNavGroups.flatMap((group) =>
  group.items
    .filter((item) => item.status === 'planned')
    .map((item) => ({ item, group: group.label })),
);

interface AppProps {
  auth?: AdminAuthApi;
  restoreOnMount?: boolean;
}

export default function App({ auth, restoreOnMount }: AppProps = {}) {
  return (
    <ErrorBoundary>
      <AdminAuthProvider api={auth} restoreOnMount={restoreOnMount}>
        <Routes>
          <Route path="login" element={<AdminLoginPage />} />
          <Route element={<RequireAdmin />}>
            <Route
              element={
                <NotificationProvider>
                  <AdminLayout />
                </NotificationProvider>
              }
            >
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="dashboard" element={<DashboardPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="branches" element={<BranchesPage />} />
              <Route path="trainers" element={<TrainersPage />} />
              <Route path="training/availability" element={<TrainerAvailabilityPage />} />
              <Route path="training/assignments" element={<TrainerAssignmentsPage />} />
              <Route path="training/schedule" element={<TrainerSchedulePage />} />
              <Route path="plans" element={<PlansPage />} />
              <Route path="members" element={<MembersPage />} />
              <Route path="attendance" element={<AttendancePage />} />
              <Route path="attendance/scanner" element={<AttendanceScannerPage />} />
              <Route path="subscriptions" element={<SubscriptionsPage />} />
              <Route path="payments" element={<PaymentsPage />} />
              <Route path="reports" element={<ReportsPage />} />
              {moduleScreens.map(({ item, group }) => (
                <Route
                  key={item.to}
                  path={item.to.slice(1)}
                  element={<ModulePage item={item} group={group} />}
                />
              ))}
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </AdminAuthProvider>
    </ErrorBoundary>
  );
}
