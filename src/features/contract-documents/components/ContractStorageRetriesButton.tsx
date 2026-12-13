"use client";

import { useRef } from "react";
import { App, Button } from "antd";
import { useRetryContractStorage } from "../hooks";
import { parseProblemDetail } from "@/lib/api/problem";

/** 서버가 복구 모드라 작업을 시작하지 않고 거절한 응답이다. 처리된 작업이 없다. */
const RETRY_PAUSED_PROBLEM_TYPE = "/problems/contract-storage-retry-paused";

export function ContractStorageRetriesButton() {
  const { modal, notification } = App.useApp();
  const retryMutation = useRetryContractStorage();
  const confirmationOpen = useRef(false);
  const requestInProgress = useRef(false);

  function confirmRetry() {
    if (confirmationOpen.current || requestInProgress.current) return;
    confirmationOpen.current = true;
    modal.confirm({
      title: "미완료 계약서 작업을 재처리할까요?",
      content: "전체 계약서의 보관·삭제 등 미완료 파일 작업을 다시 시도하고, 처리는 끝났지만 결과 알림을 아직 만들지 못한 업로드의 결과 알림을 만듭니다. 임차인 등록은 다시 하지 않으며, 일부 작업이 실패해도 다른 작업은 처리될 수 있습니다.",
      okText: "재처리",
      cancelText: "취소",
      afterClose: () => { confirmationOpen.current = false; },
      onOk: async () => {
        if (requestInProgress.current) return;
        requestInProgress.current = true;
        try {
          const result = await retryMutation.mutateAsync();
          notification.success({
            title: "미완료 작업 재처리를 요청했습니다.",
            description: `시도한 파일 작업: ${result.attempted}건. 실패한 시도도 포함되며, 0건이어도 다른 미완료 작업이 모두 정리됐다는 뜻은 아닙니다.`,
          });
        } catch (error) {
          const problem = parseProblemDetail(error);
          if (problem?.type === RETRY_PAUSED_PROBLEM_TYPE) {
            notification.warning({ title: "재처리를 시작하지 않았습니다.", description: problem.detail });
            return;
          }
          const detail = problem?.detail;
          notification.error({
            title: "재처리 결과를 확인하지 못했습니다.",
            description: `${detail ? `${detail} ` : ""}일부 작업은 이미 처리됐을 수 있습니다. 목록과 처리 상태를 확인한 뒤 다시 요청해 주세요.`,
          });
        } finally {
          requestInProgress.current = false;
        }
      },
    });
  }

  return <Button aria-label="계약서 처리 복구" loading={retryMutation.isPending} disabled={retryMutation.isPending} onClick={confirmRetry}>
    계약서 처리 복구
  </Button>;
}
