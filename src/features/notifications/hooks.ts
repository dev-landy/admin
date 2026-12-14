import { useIsMutating, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { userKeys } from "@/features/users/hooks";
import { OPERATIONAL_QUERY_OPTIONS } from "@/lib/query/query-policy";
import { fetchNotifications, fetchOutbox, requeueOutbox, dispatchNotifications, sendCustomNotification } from "./api";
import type { NotificationsListParams, OutboxListParams, SendCustomNotificationRequest } from "./types";

export const notificationKeys = {
  list: (p: NotificationsListParams) => ["notifications", "list", p] as const,
  outbox: (p: OutboxListParams) => ["notifications", "outbox", p] as const,
};

export function useNotifications(params: NotificationsListParams) {
  return useQuery({ queryKey: notificationKeys.list(params), queryFn: () => fetchNotifications(params), ...OPERATIONAL_QUERY_OPTIONS });
}

export function useOutbox(params: OutboxListParams) {
  return useQuery({ queryKey: notificationKeys.outbox(params), queryFn: () => fetchOutbox(params), ...OPERATIONAL_QUERY_OPTIONS });
}

export function useRequeueOutbox() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => requeueOutbox(id),
    retry: false,
    onSettled: () => qc.invalidateQueries({ queryKey: ["notifications", "outbox"] }),
  });
}

export function useDispatchNotifications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (size?: number) => dispatchNotifications(size),
    retry: false,
    // 발송은 무효 토큰을 지우므로 사용자의 등록 기기와 목록의 OS 집계도 다시 불러온다.
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["notifications", "outbox"] }),
      qc.invalidateQueries({ queryKey: userKeys.all }),
    ]),
  });
}

const customNotificationSendKey = ["notifications", "custom-send"] as const;

export function useSendCustomNotification() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: customNotificationSendKey,
    mutationFn: (req: SendCustomNotificationRequest) => sendCustomNotification(req),
    // 서버는 알림과 outbox를 먼저 저장한 뒤 발송하므로 서버 오류나 응답 유실에도 저장됐을 수 있다. 결과와 관계없이
    // 알림·outbox를 다시 불러오고, 발송이 무효 토큰을 지우므로 사용자 캐시도 갱신한다. 발송 결과는 재조회를 기다리지
    // 않고 돌려줘, 완료 안내와 다른 화면의 발송 잠금을 미루지 않는다.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["notifications"] });
      void qc.invalidateQueries({ queryKey: userKeys.all });
    },
  });
}

/** 커스텀 알림 발송이 응답을 기다리는 중인지 알려 준다. 보낸 화면을 떠나도 응답 전까지 true다. */
export function useIsSendingCustomNotification() {
  return useIsMutating({ mutationKey: customNotificationSendKey }) > 0;
}
