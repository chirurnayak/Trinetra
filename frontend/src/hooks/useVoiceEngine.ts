import { useCallback } from 'react';
import { useVoiceContext } from '../context/VoiceContext';

export function useVoiceEngine() {
  const { engine, conversation, snapshot } = useVoiceContext();

  const startVoiceSession = useCallback(async () => {
    await engine.unlockAndStart();
  }, [engine]);

  const listenNow = useCallback(async () => {
    await engine.unlockAudioAndMic();
    await engine.listenAndProcess();
  }, [engine]);

  const interruptSpeech = useCallback(() => {
    engine.interruptSpeech();
  }, [engine]);

  const stopListening = useCallback(() => {
    engine.stopListening();
  }, [engine]);

  const submitTextCommand = useCallback(
    async (text: string) => {
      await engine.submitManualText(text);
    },
    [engine],
  );

  const repeatLastPrompt = useCallback(async () => {
    const prompt =
      engine.getSnapshot().lastSpokenText || conversation.getContext().lastPrompt;
    await engine.speakAndListen(prompt);
  }, [engine, conversation]);

  return {
    snapshot,
    conversationContext: conversation.getContext(),
    startVoiceSession,
    listenNow,
    interruptSpeech,
    stopListening,
    submitTextCommand,
    repeatLastPrompt,
    requestMicAccess: () => engine.requestMicAccess(),
    clearLogs: () => engine.clearLogs(),
  };
}
