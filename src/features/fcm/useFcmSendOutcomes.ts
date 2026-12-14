"use client";

import { useState } from "react";

import { isOutcomeUnknown, parseProblemDetail } from "@/lib/api/problem";
import { FCM_FAILED_PROBLEM_TYPE } from "./api";

/** 같은 대상으로 다시 보내면 인앱 알림이 중복될 수 있는 등록 기기 테스트 발송 결과다. */
export type FcmSendOutcome =
  // 발송한 대상에서 다른 대상으로 옮긴 뒤 도착해 완료 안내를 보여 주지 못한 성공이다.
  | { kind: "sent"; messageId: string }
  // 서버는 인앱 알림을 저장한 뒤 푸시를 보내므로 푸시만 실패해도 인앱 알림은 이미 저장됐다.
  | { kind: "push-failed"; detail?: string }
  | { kind: "unknown"; detail: string };

/** 인앱 알림이 저장됐거나 저장됐을 수 있는 실패만 결과로 남긴다. 4xx는 저장 전에 거절된 요청이다. */
export function toFcmSendFailure(error: unknown): FcmSendOutcome | undefined {
  const problem = parseProblemDetail(error);
  if (problem?.type === FCM_FAILED_PROBLEM_TYPE) return { kind: "push-failed", detail: problem.detail };
  if (isOutcomeUnknown(error)) return { kind: "unknown", detail: problem?.detail ?? "응답을 받지 못했습니다." };
  return undefined;
}

/**
 * 발송 결과를 유저·토큰별로 남긴다. 다른 대상으로 옮긴 뒤 도착한 결과도 보낸 대상에 남겨, 그 대상으로 돌아와 다시
 * 보내기 전에 알린다. 같은 대상으로 보낸 발송의 완료를 화면에서 알리면 지운다.
 */
export function useFcmSendOutcomes() {
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, FcmSendOutcome>>(() => new Map());
  return {
    outcomeOf: (userId: number | undefined, fcmTokenId: number | null | undefined) =>
      userId === undefined || fcmTokenId == null ? undefined : outcomes.get(`${userId}/${fcmTokenId}`),
    recordOutcome: (userId: number, fcmTokenId: number, outcome: FcmSendOutcome | undefined) => setOutcomes((previous) => {
      const next = new Map(previous);
      if (outcome) next.set(`${userId}/${fcmTokenId}`, outcome);
      else next.delete(`${userId}/${fcmTokenId}`);
      return next;
    }),
  };
}
