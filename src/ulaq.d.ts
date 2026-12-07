export interface UlaqInitOptions {
  /** Project ID (publicKey) from Ulaq Console Settings. */
  projectId: string;
  /** Telemetry-only Stats Key from Ulaq Console Keys. */
  statsKey: string;
  /** Mark this browser as a QA/test device in Ulaq Console. */
  isTestDevice?: boolean;
  /** Optional initial userId to bind on initialization. */
  userId?: string;
  /** Override stats API base URL (default: https://stats.ulaq.io). */
  baseUrl?: string;
  /** Override send API base URL for inbox() (default: https://send.ulaq.io). */
  sendBaseUrl?: string;
}

export interface UlaqHelloOptions {
  /** Firebase Web SDK FCM registration token. */
  token?: string;
}

export interface UlaqReceiptOptions {
  /** Notification ID (`data.nid`). */
  nid: string;
  /** Receipt status: `1` = delivered, `2` = opened. */
  status: 1 | 2;
}

export interface UlaqTopicOptions {
  /** Firebase Web SDK FCM registration token. */
  token: string;
  /** Existing project topic key. */
  topic: string;
}

export interface InboxNotification {
  title?: string;
  body?: string;
  image?: string;
}

export interface InboxItem {
  nid: string;
  sentAt: string;
  topic?: string;
  notification?: InboxNotification;
  data?: Record<string, unknown>;
}

export interface UlaqClient {
  init(options: UlaqInitOptions): string;
  clientId(): string;
  userId(): string | null;
  identify(userId: string): Promise<unknown>;
  logout(): Promise<unknown>;
  isTestDevice(): boolean;
  setTestDevice(enabled: boolean): Promise<unknown>;
  hello(options?: UlaqHelloOptions): Promise<unknown>;
  receipt(options: UlaqReceiptOptions): Promise<unknown>;
  inbox(): Promise<InboxItem[]>;
  subscribe(options: UlaqTopicOptions): Promise<unknown>;
  unsubscribe(options: UlaqTopicOptions): Promise<unknown>;
}

export declare const Ulaq: UlaqClient;
export default Ulaq;
