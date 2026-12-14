export type FcmSendResponse = { messageId: string };

/** `expectedUserId`는 운영자가 발송 전에 확인한 토큰 소유 유저다. 그사이 소유가 바뀐 토큰이면 서버가 거절한다. */
export type SendToTokenRequest = { fcmTokenId: number; expectedUserId: number; title: string; body: string };
