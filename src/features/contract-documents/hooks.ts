import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { OPERATIONAL_QUERY_OPTIONS } from "@/lib/query/query-policy";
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

export function useContractDocument(documentId: string) {
  return useQuery({ queryKey: contractDocumentKeys.detail(documentId), queryFn: () => fetchContractDocument(documentId) });
}

export function useContractDocuments(status: ContractDocumentListStatus, page: number, size: number, filters: ContractDocumentListFilters = {}) {
  return useQuery({ queryKey: contractDocumentKeys.list(status, page, size, filters), queryFn: () => fetchContractDocuments(status, page, size, filters), ...OPERATIONAL_QUERY_OPTIONS });
}

// 원본 URL의 만료를 고려해 화면 진입과 명시적 새로고침에서 다시 발급한다.
export function useContractDocumentFiles(documentId: string) {
  return useQuery({
    queryKey: contractDocumentKeys.files(documentId), queryFn: () => fetchContractDocumentFiles(documentId),
    staleTime: 0, gcTime: 0, refetchOnWindowFocus: false,
  });
}

export function useContractDocumentDraft(documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: contractDocumentKeys.draft(documentId), queryFn: () => fetchContractDocumentDraft(documentId),
    enabled, refetchOnWindowFocus: false,
  });
}

export function useRegisterContractDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, values }: { documentId: string; values: RegisterContractDocumentRequest }) => registerContractDocument(documentId, values),
    // 등록 결과에 따라 서버가 결과 알림과 발송 대기열도 함께 만든다.
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: contractDocumentKeys.all }),
      queryClient.invalidateQueries({ queryKey: ["tenants"] }),
      queryClient.invalidateQueries({ queryKey: ["users"] }),
      queryClient.invalidateQueries({ queryKey: ["properties"] }),
      queryClient.invalidateQueries({ queryKey: ["payments"] }),
      queryClient.invalidateQueries({ queryKey: ["notifications"] }),
    ]),
  });
}

export function useRejectContractDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, ...request }: { documentId: string } & RejectContractDocumentRequest) => rejectContractDocument(documentId, request),
    // 반려 결과에 따라 서버가 결과 알림과 발송 대기열도 함께 만든다. 발송이 무효 토큰을 지우므로 사용자 캐시도 갱신한다.
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: contractDocumentKeys.all }),
      queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["users"] }),
    ]),
  });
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
