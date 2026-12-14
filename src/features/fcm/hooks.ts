import { useMutation, useQueryClient } from "@tanstack/react-query";

import { userKeys } from "@/features/users/hooks";
import { parseProblemDetail } from "@/lib/api/problem";
import { FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE, sendToToken } from "./api";
import type { SendToTokenRequest } from "./types";

/**
 * 등록 토큰 테스트 발송. 서버는 사용자 알림 목록에 CUSTOM 알림을 먼저 저장한 뒤 푸시를 보내므로,
 * 푸시가 실패해도 저장된 알림이 보이도록 결과와 관계없이 알림 목록 캐시를 새로 고친다.
 * 확인한 토큰이 사라졌거나 다른 유저의 기기가 되어 거절되면 확인한 유저의 등록 기기 목록을 다시 불러와
 * 현재 소유 상태를 보여 준다. 오류 안내가 목록 재조회를 기다리지 않도록 재조회 완료는 기다리지 않는다.
 */
export function useSendToToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: SendToTokenRequest) => sendToToken(req),
    onError: (error, { expectedUserId }) => {
      if (parseProblemDetail(error)?.type !== FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE) return;
      void queryClient.invalidateQueries({ queryKey: userKeys.fcmTokens(expectedUserId) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["notifications", "list"] }),
  });
}
