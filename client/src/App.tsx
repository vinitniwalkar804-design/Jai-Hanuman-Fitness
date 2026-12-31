import { lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RequireAuth } from './components/auth/RequireAuth';
import { RequireTrainer } from './components/auth/RequireTrainer';
import { SiteLayout } from './components/layout/SiteLayout';
import { AuthProvider } from './lib/AuthContext';
import { ChatProvider } from './lib/ChatContext';
import { NotificationProvider } from './lib/NotificationContext';
import type { AuthApi } from './lib/auth';

const HomePage = lazy(() => import('./pages/HomePage'));
const AboutPage = lazy(() => import('./pages/AboutPage'));
const MembershipPage = lazy(() => import('./pages/MembershipPage'));
const ContactPage = lazy(() => import('./pages/ContactPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const VerifyEmailPage = lazy(() => import('./pages/VerifyEmailPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const BillingPage = lazy(() => import('./pages/BillingPage'));
const AttendancePage = lazy(() => import('./pages/AttendancePage'));
const MemberTrainingPage = lazy(() => import('./pages/MemberTrainingPage'));
const TrainerDashboardPage = lazy(() => import('./pages/TrainerDashboardPage'));
const MessagesPage = lazy(() => import('./pages/MessagesPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

interface AppProps {
  auth?: AuthApi;
  restoreOnMount?: boolean;
}

export default function App({ auth, restoreOnMount }: AppProps = {}) {
  return (
    <ErrorBoundary>
      <AuthProvider api={auth} restoreOnMount={restoreOnMount}>
        <ChatProvider>
          <NotificationProvider>
            <Routes>
              <Route element={<SiteLayout />}>
                <Route index element={<HomePage />} />
                <Route path="about" element={<AboutPage />} />
                <Route path="membership" element={<MembershipPage />} />
                <Route path="contact" element={<ContactPage />} />
                <Route path="login" element={<LoginPage />} />
                <Route path="register" element={<RegisterPage />} />
                <Route path="verify-email" element={<VerifyEmailPage />} />
                <Route path="forgot-password" element={<ForgotPasswordPage />} />
                <Route path="reset-password" element={<ResetPasswordPage />} />
                <Route element={<RequireAuth />}>
                  <Route path="account" element={<AccountPage />} />
                  <Route path="billing" element={<BillingPage />} />
                  <Route path="attendance" element={<AttendancePage />} />
                  <Route path="training" element={<MemberTrainingPage />} />
                  <Route path="messages" element={<MessagesPage />} />
                  <Route path="messages/:conversationId" element={<MessagesPage />} />
                  <Route path="notifications" element={<NotificationsPage />} />
                </Route>
                <Route element={<RequireTrainer />}>
                  <Route path="trainer" element={<TrainerDashboardPage />} />
                </Route>
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </NotificationProvider>
        </ChatProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
