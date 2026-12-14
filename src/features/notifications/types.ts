export type NotificationType =
  | "DUE"
  | "OVERDUE"
  | "CONTRACT_EXPIRING"
  | "CONTRACT_STARTING"
  | "CUSTOM"
  | "PAYMENT_RECORDED"
  | "CONTRACT_REGISTERED"
  | "CONTRACT_FAILED";
export type OutboxStatus = "PENDING" | "SENDING" | "SENT" | "FAILED" | "SKIPPED";

export type Notification = {
  userEmail?: string | null;
  userPhone?: string | null;
  tenantName?: string | null;
  tenantPhone?: string | null;
  propertyName?: string | null;
  roomNumber?: string | null;

  notificationId: number;
  userId: number;
  /** 임차인과 연결되지 않은 알림(커스텀·테스트 발송 등)은 서버가 생략한다. */
  tenantId?: number | null;
  title: string;
  content: string;
  type: NotificationType;
  targetDate: string;
  sentAt: string;
  createdAt: string;
  isRead: boolean;
};

export type OutboxEvent = {
  userEmail?: string | null;
  userPhone?: string | null;
  tenantName?: string | null;
  tenantPhone?: string | null;
  propertyName?: string | null;
  roomNumber?: string | null;
  notificationTitle?: string | null;
  tenantId?: number | null;
  targetDate?: string | null;

  notificationOutboxEventId: number;
  notificationId: number;
  userId: number;
  fcmTokenId: number;
  tokenValue: string;
  status: OutboxStatus;
  attempts: number;
  lastAttemptedAt?: string | null;
  sentAt?: string | null;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
};

export type NotificationsListResponse = {
  notifications: Notification[];
  page: number;
  size: number;
  totalElements: number;
};

export type OutboxListResponse = {
  outboxes: OutboxEvent[];
  page: number;
  size: number;
  totalElements: number;
};

export type NotificationsListParams = { sort?: string;
  page?: number;
  size?: number;
  userId?: number;
  type?: NotificationType;
  isRead?: boolean;
  notificationId?: number;
  tenantId?: number;
  keyword?: string;
  createdFrom?: string;
  createdTo?: string;
  targetFrom?: string;
  targetTo?: string;
};

export type OutboxListParams = { sort?: string;
  page?: number;
  size?: number;
  userId?: number;
  status?: OutboxStatus;
  errorCode?: string;
  notificationId?: number;
  fcmTokenId?: number;
  lastAttemptedFrom?: string;
  lastAttemptedTo?: string;
  sentFrom?: string;
  sentTo?: string;
};

export type SendCustomNotificationRequest = {
  userId: number;
  title: string;
  body: string;
};

export type SendCustomNotificationResponse = {
  notificationId: number;
  sent: number;
  failed: number;
  skipped: number;
  // 알림이 커밋된 뒤 이 요청이 outbox를 선점하기 전에 다른 발송 경로가 먼저 가져간 건수.
  // 그 경로가 보내는 중이거나 이미 처리(전송·실패·건너뜀)했다는 뜻이라 누락이 아니며, 발송 결과를 읽을 때 0건과 구분해야 한다.
  alreadyClaimed: number;
  // 서버가 복구 모드라 푸시를 보내지 않고 발송 대기열에 남긴 건수. 복구 모드 해제 뒤 첫 발송이 보낸다.
  // 이 필드를 보내지 않는 이전 서버의 응답은 0건으로 읽는다.
  deferred?: number;
};

export type DispatchNotificationsResponse = {
  // 선점한 발송 건수이며 성공적으로 발송한 건수와 구분한다.
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
  alreadyClaimed: number;
};
