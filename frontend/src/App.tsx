import React from 'react';
import { Toaster } from 'react-hot-toast';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { VoiceProvider } from './context/VoiceContext';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { LandingPage } from './pages/LandingPage';

const ProtectedDashboardRoute: React.FC = () => {
  const { authSnapshot } = useAuth();
  if (authSnapshot.mode !== 'authenticated' || !authSnapshot.userProfile) {
    return <Navigate to="/auth" replace />;
  }
  return <DashboardPage />;
};

export const App: React.FC = () => {
  return (
    <VoiceProvider>
      <AuthProvider>
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: '#0B1730',
              color: '#FFFFFF',
              border: '1px solid #12B8A6',
            },
          }}
        />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/auth" element={<HomePage />} />
            <Route path="/login" element={<HomePage />} />
            <Route path="/dashboard" element={<ProtectedDashboardRoute />} />
            <Route path="/dashboard/:moduleSlug" element={<ProtectedDashboardRoute />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </VoiceProvider>
  );
};

export default App;
