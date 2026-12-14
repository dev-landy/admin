import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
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

export function useSendCustomNotification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SendCustomNotificationRequest) => sendCustomNotification(req),
    // 서버는 알림과 outbox를 먼저 저장한 뒤 발송하므로 서버 오류나 응답 유실에도 저장됐을 수 있다. 결과와 관계없이
    // 알림·outbox를 다시 불러오고, 발송이 무효 토큰을 지우므로 사용자 캐시도 갱신한다.
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["notifications"] }),
      qc.invalidateQueries({ queryKey: userKeys.all }),
    ]),
  });
}
