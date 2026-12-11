import { RecaptchaVerifier, type Auth, type RecaptchaParameters } from 'firebase/auth';

export interface VerifierLike {
  render: () => Promise<number>;
  clear: () => void;
}

export type RecaptchaVerifierFactory = (
  auth: Auth,
  containerOrId: HTMLElement | string,
  parameters?: RecaptchaParameters,
) => VerifierLike;

export class RecaptchaManagerError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'RecaptchaManagerError';
    this.code = code;
  }
}

/**
 * Centralized singleton manager guaranteeing at most ONE active Firebase RecaptchaVerifier
 * instance at any time across React re-renders, StrictMode remounts, retries, and phone changes.
 */
export class RecaptchaManager {
  private activeVerifier: VerifierLike | null = null;
  private activeHostId: string | null = null;
  private activeSlotElement: HTMLElement | null = null;
  private slotCounter = 0;
  private initLock: Promise<VerifierLike> | null = null;
  private readonly factory: RecaptchaVerifierFactory;

  constructor(factory?: RecaptchaVerifierFactory) {
    this.factory =
      factory ??
      ((auth, containerOrId, parameters) => new RecaptchaVerifier(auth, containerOrId, parameters));
  }

  public get hasActiveVerifier(): boolean {
    return this.activeVerifier !== null;
  }

  public clear(): void {
    const verifier = this.activeVerifier;
    this.activeVerifier = null;

    if (verifier) {
      try {
        verifier.clear();
      } catch {
        // Ignore clear errors if Google reCAPTCHA widget was already detached
      }
    }

    if (this.activeSlotElement && this.activeSlotElement.parentNode) {
      this.activeSlotElement.parentNode.removeChild(this.activeSlotElement);
    }
    this.activeSlotElement = null;

    if (this.activeHostId && typeof document !== 'undefined') {
      const host = document.getElementById(this.activeHostId);
      if (host) {
        host.innerHTML = '';
      }
    }
    this.activeHostId = null;
  }

  /**
   * Clear any prior verifier/widget state and initialize exactly one fresh RecaptchaVerifier
   * mounted on a disposable child slot inside `hostContainerId` so Google reCAPTCHA never
   * collides with previously rendered DOM element references.
   */
  public async acquireVerifier(
    auth: Auth,
    hostContainerId: string,
  ): Promise<VerifierLike> {
    if (this.initLock) {
      return this.initLock;
    }

    const run = async (): Promise<VerifierLike> => {
      this.clear();

      if (typeof document === 'undefined') {
        throw new RecaptchaManagerError(
          'auth/captcha-check-failed',
          'reCAPTCHA verification requires a browser DOM environment.',
        );
      }

      const host = document.getElementById(hostContainerId);
      if (!host) {
        throw new RecaptchaManagerError(
          'auth/captcha-check-failed',
          'reCAPTCHA verification container is missing. Please reload the page and try again.',
        );
      }

      // Remove any stale children left in the host container
      host.innerHTML = '';

      // Create a fresh disposable element so grecaptcha never reports "already been rendered in this element"
      this.slotCounter += 1;
      const slot = document.createElement('div');
      slot.id = `${hostContainerId}-slot-${this.slotCounter}`;
      host.appendChild(slot);

      this.activeHostId = hostContainerId;
      this.activeSlotElement = slot;

      let verifier: VerifierLike;
      try {
        verifier = this.factory(auth, slot, {
          size: 'invisible',
          'expired-callback': () => {
            this.clear();
          },
        });
        this.activeVerifier = verifier;
        await verifier.render();
        return verifier;
      } catch (err) {
        this.clear();
        const rawMsg = err instanceof Error ? err.message : String(err);
        if (/already been rendered/i.test(rawMsg)) {
          throw new RecaptchaManagerError(
            'auth/captcha-check-failed',
            'Security verification widget was reset after a duplicate render attempt. Please try sending the OTP once more.',
          );
        }
        throw err;
      }
    };

    this.initLock = run().finally(() => {
      this.initLock = null;
    });

    return this.initLock;
  }
}

export const sharedRecaptchaManager = new RecaptchaManager();
