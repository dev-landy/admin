import { apiClient } from "@/lib/api/client";
import type { FcmSendResponse, SendToTokenRequest } from "./types";

export async function sendToToken({ fcmTokenId, ...body }: SendToTokenRequest): Promise<FcmSendResponse> {
  const { data } = await apiClient.post<FcmSendResponse>(
    `/v1/admin/fcm-tokens/${fcmTokenId}/test-messages`,
    body,
  );
  return data;
}
