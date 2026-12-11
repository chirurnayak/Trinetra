import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AuthWorkflowController, type AuthWorkflowSnapshot } from '../modules/authentication';
import { useVoiceContext } from './VoiceContext';

interface AuthContextValue {
  controller: AuthWorkflowController;
  authSnapshot: AuthWorkflowSnapshot;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { engine } = useVoiceContext();
  const controllerRef = useRef<AuthWorkflowController | null>(null);

  if (!controllerRef.current) {
    controllerRef.current = new AuthWorkflowController(engine, {
      deferGreetingToDashboard: true,
      directAccess: false,
    });
  }

  const controller = controllerRef.current;
  const [authSnapshot, setAuthSnapshot] = useState<AuthWorkflowSnapshot>(() =>
    controller.getSnapshot(),
  );

  useEffect(() => {
    controller.bindToVoiceEngine();
    const unsubscribe = controller.subscribe(setAuthSnapshot);
    return () => {
      unsubscribe();
    };
  }, [controller]);

  const value = useMemo(() => ({ controller, authSnapshot }), [controller, authSnapshot]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
