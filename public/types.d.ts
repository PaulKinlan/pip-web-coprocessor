interface DocumentPictureInPictureOptions {
  width?: number;
  height?: number;
  disallowReturnToOpener?: boolean;
}

interface DocumentPictureInPicture {
  readonly window: Window | null;
  requestWindow(options?: DocumentPictureInPictureOptions): Promise<Window>;
}

interface NavigationDestinationLike {
  readonly url: string;
}

interface NavigateEventLike extends Event {
  readonly canIntercept: boolean;
  readonly hashChange: boolean;
  readonly downloadRequest: string | null;
  readonly formData: FormData | null;
  readonly destination: NavigationDestinationLike;
  readonly signal: AbortSignal;
  intercept(options?: { handler?: () => Promise<void> | void }): void;
}

interface NavigationLike extends EventTarget {
  addEventListener(
    type: "navigate",
    listener: (event: NavigateEventLike) => void,
    options?: boolean | AddEventListenerOptions
  ): void;
}

interface UserActivationLike {
  readonly isActive: boolean;
  readonly hasBeenActive: boolean;
}

interface Window {
  documentPictureInPicture?: DocumentPictureInPicture;
  navigation?: NavigationLike;
}

interface Navigator {
  readonly userActivation?: UserActivationLike;
}

interface Element {
  append(...nodes: (Node | string)[]): void;
}
