// Notification types shared by the server and the browser. Nothing here may
// touch secrets or Node-only APIs.

export type NotificationKind = "completed" | "failed" | "emailed";

export type AppNotification = {
  /** Stable per event, e.g. "JOB-1A2B3C4D:completed:1765000000000", so repeats are ignored. */
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  jobId: string;
  createdAt: number;
  read: boolean;
};

export type NotificationSnapshot = { items: AppNotification[]; unread: number };
