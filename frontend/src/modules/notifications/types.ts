export type NotificationKind =
  | "reply"
  | "like"
  | "open-play"
  | "venue"
  | "equipment"
  | "application"
  | "system";

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  href: string;
  created_at: string;
  read_at: string | null;
  unread: boolean;
}

export interface NotificationPage {
  items: NotificationItem[];
  next_cursor: string | null;
}
