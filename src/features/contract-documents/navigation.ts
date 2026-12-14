import { fetchContractDocuments } from "./api";
import { optionalPositiveInteger, optionalDate } from "@/lib/navigation/listParams";
import type { ContractDocument, ContractDocumentListFilters, ContractDocumentListStatus } from "./types";

const LIST_PATH = "/contract-documents";
function positiveInteger(value: string | null, fallback: number, max: number) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && number <= max ? number : fallback;
}

// returnTo는 사용자가 바꿀 수 있는 값이므로 알려진 목록 경로만 돌아갈 곳으로 인정한다.
export function contractListReturnPath(value: string | null | undefined) {
  const fallback = LIST_PATH;
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f]/.test(value)) return fallback;
  try {
    const url = new URL(value, "https://admin.invalid");
    if (url.origin !== "https://admin.invalid" || url.pathname !== LIST_PATH) return fallback;
    if (url.searchParams.has("page")) url.searchParams.set("page", String(positiveInteger(url.searchParams.get("page"), 1, 1_000_000)));
    if (url.searchParams.has("size")) url.searchParams.set("size", String(positiveInteger(url.searchParams.get("size"), 20, 100)));
    if (url.searchParams.has("status") && url.searchParams.get("status") !== "completed") url.searchParams.delete("status");
    return `${LIST_PATH}${url.search}`;
  } catch { return fallback; }
}

export function contractReviewPath(documentId: string, returnPath: string, position = 0) {
  const params = new URLSearchParams({ returnTo: contractListReturnPath(returnPath), position: String(Math.max(0, position)) });
  return `${LIST_PATH}/${encodeURIComponent(documentId)}?${params.toString()}`;
}

export function contractReviewPosition(value: string | null, size: number) {
  const position = Number(value);
  return Number.isSafeInteger(position) && position >= 0 && position < size ? position : 0;
}

// 대기 문서는 아직 등록 임차인·처리 결과·처리 완료일이 없다. 완료 목록의 조건이 대기 목록 주소나 반환 경로에 남아도
// (완료 목록에서 문서 ID로 대기 문서를 연 경우 등) 대기열이 비어 보이지 않게 뺀다.
const COMPLETED_ONLY_FILTERS = { tenantId: undefined, documentStatus: undefined, updatedFrom: undefined, updatedTo: undefined };

/** 목록 주소의 조건을 읽는다. 연속 검수도 사용자가 좁힌 대기열 안에서 다음 문서를 찾는다. */
export function contractListFilters(params: URLSearchParams, status: ContractDocumentListStatus): ContractDocumentListFilters {
  const documentStatus = params.get("documentStatus");
  const uploadId = params.get("uploadId");
  const filters: ContractDocumentListFilters = {
    userId: optionalPositiveInteger(params.get("userId")),
    propertyId: optionalPositiveInteger(params.get("propertyId")),
    tenantId: optionalPositiveInteger(params.get("tenantId")),
    uploadId: uploadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uploadId) ? uploadId : undefined,
    documentStatus: documentStatus === "REGISTERED" || documentStatus === "REJECTED" ? documentStatus : undefined,
    createdFrom: optionalDate(params.get("createdFrom")),
    createdTo: optionalDate(params.get("createdTo")),
    updatedFrom: optionalDate(params.get("updatedFrom")),
    updatedTo: optionalDate(params.get("updatedTo")),
  };
  return status === "PENDING" ? { ...filters, ...COMPLETED_ONLY_FILTERS } : filters;
}

function contractListSort(params: URLSearchParams): Pick<ContractDocumentListFilters, "sort"> {
  const sort = params.get("sort");
  return sort && /^(contractDocumentId|createdAt|updatedAt),(asc|desc)$/.test(sort) ? { sort } : {};
}

export async function findNextPendingContract(documentId: string, returnPath: string, position: number): Promise<{
  document?: ContractDocument; returnPath: string; position: number;
}> {
  const path = contractListReturnPath(returnPath);
  const url = new URL(path, "https://admin.invalid");
  const page = positiveInteger(url.searchParams.get("page"), 1, 1_000_000);
  const size = positiveInteger(url.searchParams.get("size"), 20, 100);
  const filters = { ...contractListFilters(url.searchParams, "PENDING"), ...contractListSort(url.searchParams) };
  let result = await fetchContractDocuments("PENDING", page, size, filters);
  const maxPage = Math.max(1, Math.ceil(result.totalElements / size));
  let currentPage = page;
  if (page > maxPage) {
    // 마지막 행을 처리하면 페이지 하나가 통째로 사라질 수 있다. 남은 대기열의 마지막 페이지에서 이어간다.
    result = await fetchContractDocuments("PENDING", maxPage, size, filters);
    currentPage = maxPage;
    url.searchParams.set("page", String(maxPage));
  }
  function choose(hint: number) {
    const available = result.documents.filter((document) => document.documentId !== documentId && document.status === "PENDING_REVIEW");
    const document = available[contractReviewPosition(String(hint), size)] ?? available[0];
    return document ? { document, returnPath: `${LIST_PATH}${url.search}`, position: result.documents.indexOf(document) } : undefined;
  }
  const next = choose(currentPage === page ? position : 0);
  if (next) return next;
  if (result.totalElements > 0) {
    // 조회 사이에 다른 관리자가 문서를 처리할 수 있다. 한 페이지가 끝났다고 전체 완료로 보지 않고 첫 페이지를 다시 확인한다.
    result = await fetchContractDocuments("PENDING", 1, size, filters);
    url.searchParams.set("page", "1");
    const first = choose(0);
    if (first) return first;
    if (result.totalElements > 0) throw new Error("다음 계약서를 확정하지 못했습니다. 대기 목록을 다시 확인해 주세요.");
  }
  return { returnPath: `${LIST_PATH}${url.search}`, position: 0 };
}
