import { apiClient } from "@/lib/api/client";
import type { FcmSendResponse, SendToTokenRequest } from "./types";

/**
 * 토큰이 없거나 비활성화됐거나 확인한 유저의 토큰이 아니어서, 서버가 인앱 알림을 만들기 전에 거절한 응답이다.
 * 확인한 뒤 같은 기기가 다른 계정으로 로그인하면 토큰 소유가 바뀐다.
 */
export const FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE = "/problems/fcm-token-not-found";

/** 서버가 인앱 알림을 저장한 뒤 푸시 발송에 실패한 응답이다. 다시 보내면 같은 인앱 알림이 하나 더 저장된다. */
export const FCM_FAILED_PROBLEM_TYPE = "/problems/fcm-failed";

export async function sendToToken({ fcmTokenId, ...body }: SendToTokenRequest): Promise<FcmSendResponse> {
  const { data } = await apiClient.post<FcmSendResponse>(
    `/v1/admin/fcm-tokens/${fcmTokenId}/test-messages`,
    body,
  );
  return data;
}
