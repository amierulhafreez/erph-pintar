import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { LandingPortal } from './pages/LandingPortal.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { MigrationNotice } from './components/MigrationNotice.tsx';
import './index.css';

const App = lazy(() => import('./App.tsx'));

const RouteLoader = () => (
  <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 px-4 text-center">
    <img
      src="/assets/logo.png"
      alt="e-RPH Pintar"
      className="w-14 h-14 rounded-2xl shadow-md mb-3 animate-pulse"
    />
    <p className="text-sm font-bold text-slate-800">Memuatkan modul e-RPH Pintar...</p>
  </div>
);

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <BrowserRouter>
      <MigrationNotice />
      <Routes>
        {/* Landing Portal for all subjects */}
        <Route path="/" element={<LandingPortal />} />

        {/* Direct links to Feedback Modal */}
        <Route path="/maklum-balas" element={<LandingPortal openFeedbackOnLoad />} />
        <Route path="/maklumbalas" element={<LandingPortal openFeedbackOnLoad />} />
        <Route path="/feedback" element={<LandingPortal openFeedbackOnLoad />} />

        {/* Dynamic subject routes: /kimia, /biologi, /fizik, /sains, /Sains-KP2027, /matematik, /matematik-tambahan */}
        <Route
          path="/:subjectParam"
          element={
            <Suspense fallback={<RouteLoader />}>
              <App />
            </Suspense>
          }
        />

        {/* Catch-all redirect to portal */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </ErrorBoundary>
);
