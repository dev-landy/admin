import type { CSSProperties } from "react";
import { Alert } from "antd";

import type { FcmSendOutcome } from "../useFcmSendOutcomes";

const SENT_GUIDANCE = "같은 내용을 다시 보내면 인앱 알림과 푸시가 한 번 더 발송됩니다.";
const PUSH_FAILED_GUIDANCE = "인앱 알림은 이미 저장됐으므로 다시 보내면 같은 인앱 알림이 하나 더 저장됩니다.";
const MAYBE_SAVED_GUIDANCE = "인앱 알림이 이미 저장됐을 수 있으니 알림 목록에서 확인한 뒤 다시 보내세요.";

// 성공은 완료를 알리지 못하고 늦게 도착한 것만 남기므로 언제 보여 줘도 이전 발송의 결과다.
const SENT_TITLE = "이전 발송을 완료했습니다.";
const FAILURE_TITLES: Record<Exclude<FcmSendOutcome["kind"], "sent">, { current: string; previous: string }> = {
  "push-failed": { current: "푸시를 보내지 못했습니다.", previous: "이전 발송의 푸시를 보내지 못했습니다." },
  unknown: { current: "발송 결과를 확인하지 못했습니다.", previous: "이전 발송 결과를 확인하지 못했습니다." },
};

/** 다시 보내면 인앱 알림이 중복될 수 있는 이전 발송 결과다. 발송 확인 창(`previous`)에서는 안내만 다시 보여 준다. */
export function FcmSendOutcomeAlert({ outcome, previous = false, style }: { outcome: FcmSendOutcome; previous?: boolean; style?: CSSProperties }) {
  const detail = outcome.kind === "sent" ? `messageId: ${outcome.messageId}` : outcome.detail;
  const guidance = outcome.kind === "sent" ? SENT_GUIDANCE : outcome.kind === "push-failed" ? PUSH_FAILED_GUIDANCE : MAYBE_SAVED_GUIDANCE;
  return <Alert type={outcome.kind === "sent" ? "info" : "warning"} showIcon style={style}
    title={outcome.kind === "sent" ? SENT_TITLE : FAILURE_TITLES[outcome.kind][previous ? "previous" : "current"]}
    description={<>{!previous && detail && <div>{detail}</div>}<div>{guidance}</div></>} />;
}
