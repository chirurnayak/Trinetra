import type { ContextManager } from './contextManager';

export type ModuleCleanupHook = () => void | Promise<void>;

/**
 * Global voice-first module navigation manager with history stack
 * and safe pause/cleanup hooks when switching between features.
 */
export class NavigationManager {
  private historyStack: string[] = [];
  private cleanupHooks = new Map<string, ModuleCleanupHook>();

  constructor(
    private readonly contextManager: ContextManager,
    private readonly onRouteChange?: (moduleId: string) => void,
  ) {}

  public registerModuleCleanup(moduleId: string, hook: ModuleCleanupHook): () => void {
    this.cleanupHooks.set(moduleId, hook);
    return () => {
      if (this.cleanupHooks.get(moduleId) === hook) {
        this.cleanupHooks.delete(moduleId);
      }
    };
  }

  public async switchTo(targetModule: string, pushHistory = true): Promise<string> {
    const current = this.contextManager.getActiveModule();
    if (current !== targetModule) {
      const cleanup = this.cleanupHooks.get(current);
      if (cleanup) {
        try {
          await cleanup();
        } catch {
          // Best-effort cleanup when interrupting an active module
        }
      }
      if (pushHistory && current) {
        this.historyStack.push(current);
      }
      this.contextManager.setActiveModule(targetModule);
      this.onRouteChange?.(targetModule);
    }
    return targetModule;
  }

  public async goBack(): Promise<string | null> {
    const previous = this.historyStack.pop() ?? this.contextManager.getPreviousModule();
    if (!previous) {
      return null;
    }
    await this.switchTo(previous, false);
    return previous;
  }

  public async returnToDashboard(): Promise<string> {
    return this.switchTo('home', true);
  }
}
