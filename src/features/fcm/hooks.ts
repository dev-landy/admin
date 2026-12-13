import { useMutation, useQueryClient } from "@tanstack/react-query";

import { sendToToken } from "./api";
import type { SendToTokenRequest } from "./types";

/**
 * 등록 토큰 테스트 발송. 서버는 사용자 알림 목록에 CUSTOM 알림을 먼저 저장한 뒤 푸시를 보내므로,
 * 푸시가 실패해도 저장된 알림이 보이도록 결과와 관계없이 알림 목록 캐시를 새로 고친다.
 */
export function useSendToToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: SendToTokenRequest) => sendToToken(req),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["notifications", "list"] }),
  });
}
