export type FcmSendResponse = { messageId: string };

export type SendToTokenRequest = { fcmTokenId: number; title: string; body: string };
