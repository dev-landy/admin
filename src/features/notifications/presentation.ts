import type { NotificationType, OutboxStatus } from "./types";

export const NOTIFICATION_TYPE_OPTIONS: { label: string; value: NotificationType }[] = [
  { label: "납부일", value: "DUE" },
  { label: "연체", value: "OVERDUE" },
  { label: "계약 만료 예정", value: "CONTRACT_EXPIRING" },
  { label: "계약 시작 예정", value: "CONTRACT_STARTING" },
  { label: "커스텀", value: "CUSTOM" },
  { label: "납부 확인", value: "PAYMENT_RECORDED" },
  { label: "계약 등록 완료", value: "CONTRACT_REGISTERED" },
  { label: "계약 등록 실패", value: "CONTRACT_FAILED" },
];

/** 알림 유형의 화면 표시 이름이다. 목록에 없는 새 유형은 원문을 그대로 보여 준다. */
export function notificationTypeLabel(type: string): string {
  return NOTIFICATION_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type;
}

export const OUTBOX_STATUS_OPTIONS: { label: string; value: OutboxStatus }[] = [
  { label: "대기 · PENDING", value: "PENDING" },
  { label: "발송 중 · SENDING", value: "SENDING" },
  { label: "발송 완료 · SENT", value: "SENT" },
  { label: "실패 · FAILED", value: "FAILED" },
  { label: "건너뜀 · SKIPPED", value: "SKIPPED" },
];
