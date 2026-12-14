import type { BatchExecutionStatus, BatchExitCode } from "./types";

export const BATCH_EXECUTION_STATUS_COLOR: Record<BatchExecutionStatus, string> = {
  COMPLETED: "green",
  STARTING: "blue",
  STARTED: "processing",
  STOPPING: "orange",
  STOPPED: "orange",
  FAILED: "red",
  ABANDONED: "volcano",
  UNKNOWN: "default",
};

export const BATCH_EXECUTION_STATUS_OPTIONS: { label: string; value: BatchExecutionStatus }[] = [
  { label: "완료 · COMPLETED", value: "COMPLETED" },
  { label: "시작 준비 · STARTING", value: "STARTING" },
  { label: "실행 중 · STARTED", value: "STARTED" },
  { label: "중단 중 · STOPPING", value: "STOPPING" },
  { label: "중단됨 · STOPPED", value: "STOPPED" },
  { label: "실패 · FAILED", value: "FAILED" },
  { label: "재시작 불가 · ABANDONED", value: "ABANDONED" },
  { label: "상태 불명 · UNKNOWN", value: "UNKNOWN" },
];

export function batchExecutionStatusColor(status: BatchExecutionStatus): string {
  return BATCH_EXECUTION_STATUS_COLOR[status] ?? "default";
}

// 서버는 Job 실행의 종료 코드로 거른다. 일부 사용자 실패(COMPLETED_WITH_USER_FAILURES)는 Step의
// 종료 코드이고 성공분을 처리한 Job은 FAILED로 남으므로, FAILED 실행을 찾은 뒤 상세의 Step 결과로 확인한다.
// 종료 코드의 의미를 쉽게 구분하도록 한국어 설명을 붙인다.
export const BATCH_EXIT_CODE_OPTIONS: { label: string; value: BatchExitCode }[] = [
  { label: "COMPLETED (정상 완료)", value: "COMPLETED" },
  { label: "FAILED (실패)", value: "FAILED" },
  { label: "STOPPED (중단)", value: "STOPPED" },
  { label: "NOOP (대상 없음)", value: "NOOP" },
  { label: "UNKNOWN (알 수 없음)", value: "UNKNOWN" },
];

export function batchExecutionStatusLabel(status: BatchExecutionStatus): string {
  return BATCH_EXECUTION_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;
}
