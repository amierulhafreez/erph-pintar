import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import App from './App.tsx';
import { LandingPortal } from './pages/LandingPortal.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { MigrationNotice } from './components/MigrationNotice.tsx';
import './index.css';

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

        {/* Dynamic subject routes: /kimia, /biologi, /fizik, /sains, /matematik, /matematik-tambahan */}
        <Route path="/:subjectParam" element={<App />} />

        {/* Catch-all redirect to portal */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </ErrorBoundary>
);
