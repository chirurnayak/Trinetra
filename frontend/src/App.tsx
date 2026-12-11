import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { VoiceProvider } from './context/VoiceContext';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';

const ProtectedDashboardRoute: React.FC = () => {
  const { authSnapshot } = useAuth();
  if (authSnapshot.mode !== 'authenticated' || !authSnapshot.userProfile) {
    return <Navigate to="/" replace />;
  }
  return <DashboardPage />;
};

export const App: React.FC = () => {
  return (
    <VoiceProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<HomePage />} />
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
