import { useCallback, useSyncExternalStore } from "react";
import { notifyManager, type Query, type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { OPERATIONAL_QUERY_OPTIONS } from "@/lib/query/query-policy";
import { invalidateRentalIdentityQueries } from "@/lib/query/rental-identity";
import {
  fetchContractDocument, fetchContractDocuments, fetchContractDocumentDraft, fetchContractDocumentFiles,
  registerContractDocument, rejectContractDocument, retryContractStorage,
} from "./api";
import type {
  ContractDocumentListFilters, ContractDocumentListStatus, RegisterContractDocumentRequest, RejectContractDocumentRequest,
} from "./types";

export const contractDocumentKeys = {
  all: ["contract-documents"] as const,
  list: (status: ContractDocumentListStatus, page: number, size: number, filters: ContractDocumentListFilters = {}) => ["contract-documents", "list", status, page, size, filters] as const,
  detail: (id: string) => ["contract-documents", id, "detail"] as const,
  files: (id: string) => ["contract-documents", id, "files"] as const,
  draft: (id: string) => ["contract-documents", id, "draft"] as const,
};

// 원본 파일은 화면 진입과 명시적 새로고침에서만 다시 발급한다. 등록·반려 뒤에 다시 조회하면 원본 URL 발급 기록만
// 늘고, 실패해 화면에 남을 때는 보던 이미지의 확대·회전이 초기화된다.
function isContractDocumentQueryExceptFiles(query: Query) {
  return query.queryKey[0] === "contract-documents" && query.queryKey[2] !== "files";
}

export function useContractDocument(documentId: string) {
  return useQuery({
    queryKey: contractDocumentKeys.detail(documentId), queryFn: () => fetchContractDocument(documentId),
    // 목록에서 처리된 것으로 보이는 계약서도 캐시에는 이전 상세가 남아 있을 수 있다. 검수 화면에 들어올 때마다 다시 받고,
    // 받기 전에는 입력을 열지 않는다.
    refetchOnMount: "always",
  });
}

export function useContractDocuments(status: ContractDocumentListStatus, page: number, size: number, filters: ContractDocumentListFilters = {}) {
  return useQuery({ queryKey: contractDocumentKeys.list(status, page, size, filters), queryFn: () => fetchContractDocuments(status, page, size, filters), ...OPERATIONAL_QUERY_OPTIONS });
}

// 원본 URL의 만료를 고려해 화면 진입과 명시적 새로고침에서 다시 발급한다.
export function useContractDocumentFiles(documentId: string) {
  return useQuery({
    queryKey: contractDocumentKeys.files(documentId), queryFn: () => fetchContractDocumentFiles(documentId),
    // 다시 조회하면 원본 주소를 새로 발급해 보던 이미지의 확대·회전이 초기화되므로 관리자가 원본 새로고침을 누를 때만 받는다.
    staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
}

export function useContractDocumentDraft(documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: contractDocumentKeys.draft(documentId), queryFn: () => fetchContractDocumentDraft(documentId),
    enabled, refetchOnWindowFocus: false,
  });
}

const registrationKey = (documentId: string) => ["contract-documents", documentId, "registration"] as const;
const rejectionKey = (documentId: string) => ["contract-documents", documentId, "rejection"] as const;

// 화면을 떠나 구독이 없는 상세는 무효화해도 다시 조회하지 않는다. 등록·반려 전에 시작한 상세 조회가 그 뒤에 끝나면
// 이전 상태가 새 데이터로 남으므로 그 조회를 먼저 취소한다. 무효화된 상세는 다시 열 때 새로 조회한다.
// 등록·반려는 이 취소를 기다려 무효화를 시작한 뒤에 끝나므로, 같은 계약서를 연 화면은 응답을 기다리는 동안과
// 그 뒤 상세를 다시 받는 동안을 끊김 없이 본다.
function cancelDetailBeforeInvalidation(queryClient: QueryClient, documentId: string) {
  return queryClient.cancelQueries({ queryKey: contractDocumentKeys.detail(documentId), exact: true });
}

export function useRegisterContractDocument(documentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: registrationKey(documentId),
    mutationFn: (values: RegisterContractDocumentRequest) => registerContractDocument(documentId, values),
    // 등록은 임차인·납부 이력과 함께 건물을 만들거나 고치고, 결과 알림과 발송 대기열도 만든다.
    // 응답을 잃어도 서버에서 처리됐을 수 있으므로 실패해도 다시 조회한다. 계약서 목록·상세는 식별정보 무효화에 들어 있다.
    // 등록 결과는 재조회를 기다리지 않고 돌려줘 완료 안내를 미루지 않는다.
    onSettled: async () => {
      await cancelDetailBeforeInvalidation(queryClient, documentId);
      void invalidateRentalIdentityQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: contractDocumentKeys.draft(documentId) });
    },
  });
}

export function useRejectContractDocument(documentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: rejectionKey(documentId),
    mutationFn: (request: RejectContractDocumentRequest) => rejectContractDocument(documentId, request),
    // 반려 결과에 따라 서버가 결과 알림과 발송 대기열도 함께 만든다. 발송이 무효 토큰을 지우므로 사용자 캐시도 갱신한다.
    // 응답을 잃어도 서버에서 처리됐을 수 있으므로 실패해도 다시 조회한다. 등록과 같은 이유로 재조회를 기다리지 않는다.
    onSettled: async () => {
      await cancelDetailBeforeInvalidation(queryClient, documentId);
      void queryClient.invalidateQueries({ predicate: isContractDocumentQueryExceptFiles });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

/** 등록·반려 중 이 계약서에 보낸 요청이다. */
export type ContractDocumentDecision = "registration" | "rejection";

/**
 * 이 계약서에 보내고 응답을 기다리는 등록·반려를 알려 준다. 요청을 보낸 입력 화면이 사라져도 응답을 받아 상세 무효화를
 * 시작할 때까지 남는다. 화면을 그린 뒤 구독을 시작하기 전에 끝난 요청도 놓치지 않도록, 그릴 때마다 요청 캐시의 지금 상태를
 * 읽는다. 첫 렌더의 결과를 보관했다가 구독 뒤의 변경으로만 바꾸면 그 사이에 끝난 요청을 계속 기다린다.
 */
export function usePendingContractDocumentDecision(documentId: string): ContractDocumentDecision | undefined {
  const queryClient = useQueryClient();
  // 요청 캐시는 다른 화면이 요청을 준비하며 그리는 중에도 알리므로, 다시 그리는 것은 다음 차례로 미룬다.
  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getMutationCache().subscribe(() => notifyManager.schedule(onChange)), [queryClient]);
  const read = (): ContractDocumentDecision | undefined => {
    if (queryClient.isMutating({ mutationKey: registrationKey(documentId) }) > 0) return "registration";
    return queryClient.isMutating({ mutationKey: rejectionKey(documentId) }) > 0 ? "rejection" : undefined;
  };
  return useSyncExternalStore(subscribe, read, read);
}

export function useRetryContractStorage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: retryContractStorage,
    // 응답이 유실돼도 일부 작업은 처리됐을 수 있으므로 POST를 자동 재시도하지 않는다.
    retry: false,
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: contractDocumentKeys.all }),
      queryClient.invalidateQueries({ queryKey: ["tenants"] }),
      queryClient.invalidateQueries({ queryKey: ["users"] }),
      queryClient.invalidateQueries({ queryKey: ["properties"] }),
      queryClient.invalidateQueries({ queryKey: ["payments"] }),
      queryClient.invalidateQueries({ queryKey: ["notifications"] }),
    ]),
  });
}
