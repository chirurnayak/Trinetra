import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ConversationManager, VoiceEngine } from '../modules/voice';
import type { VoiceEngineSnapshot } from '../types/voice';

interface VoiceContextValue {
  engine: VoiceEngine;
  conversation: ConversationManager;
  snapshot: VoiceEngineSnapshot;
}

const VoiceContext = createContext<VoiceContextValue | null>(null);

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export const VoiceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const engineRef = useRef<VoiceEngine | null>(null);
  const conversationRef = useRef<ConversationManager | null>(null);

  if (!engineRef.current) {
    engineRef.current = new VoiceEngine();
  }
  if (!conversationRef.current) {
    conversationRef.current = new ConversationManager(engineRef.current);
  }

  const engine = engineRef.current;
  const conversation = conversationRef.current;

  const [snapshot, setSnapshot] = useState<VoiceEngineSnapshot>(() => engine.getSnapshot());

  useEffect(() => {
    const unsubscribe = engine.subscribe(setSnapshot);
    void engine.initializeCapabilities();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      if (isEditableElement(event.target)) return;

      // Prevent page scrolling when using Spacebar as voice trigger
      event.preventDefault();
      void engine.handleSpacebarShortcut();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe();
      engine.dispose();
    };
  }, [engine]);

  const value = useMemo(
    () => ({ engine, conversation, snapshot }),
    [engine, conversation, snapshot],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
};

export function useVoiceContext(): VoiceContextValue {
  const ctx = useContext(VoiceContext);
  if (!ctx) {
    throw new Error('useVoiceContext must be used inside a VoiceProvider');
  }
  return ctx;
}
