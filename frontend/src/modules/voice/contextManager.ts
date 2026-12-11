import type { SupportedLanguage } from '../../types/voice';

export interface VoiceContextState {
  activeModule: string;
  previousModule: string | null;
  language: SupportedLanguage;
  memory: Record<string, string>;
}

/**
 * Centralized conversation and module context store shared across Trinetra.
 */
export class ContextManager {
  private activeModule = 'home';
  private previousModule: string | null = null;
  private language: SupportedLanguage = 'en-IN';
  private memory: Record<string, string> = {};

  public getState(): VoiceContextState {
    return {
      activeModule: this.activeModule,
      previousModule: this.previousModule,
      language: this.language,
      memory: { ...this.memory },
    };
  }

  public setActiveModule(moduleId: string): void {
    if (moduleId !== this.activeModule) {
      this.previousModule = this.activeModule;
      this.activeModule = moduleId;
      this.memory.last_module = moduleId;
    }
  }

  public getActiveModule(): string {
    return this.activeModule;
  }

  public getPreviousModule(): string | null {
    return this.previousModule;
  }

  public setMemoryValue(key: string, value: string): void {
    this.memory[key] = value;
  }

  public getMemoryValue(key: string): string | undefined {
    return this.memory[key];
  }

  public getMemory(): Record<string, string> {
    return { ...this.memory };
  }

  public setLanguage(lang: SupportedLanguage): void {
    this.language = lang;
  }

  public getLanguage(): SupportedLanguage {
    return this.language;
  }
}
