import { useMutation } from "@tanstack/react-query";

import { sendToToken } from "./api";
import type { SendToTokenRequest } from "./types";

// 인프라 테스트 발송 — 서버 상태 캐시와 무관하므로 invalidation 없음.

export function useSendToToken() {
  return useMutation({ mutationFn: (req: SendToTokenRequest) => sendToToken(req) });
}
