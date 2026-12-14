import type { Query, QueryClient } from "@tanstack/react-query";

/**
 * 건물명·주소와 임차인 이름·호실을 함께 표시하는 화면의 캐시다. 알림톡 템플릿처럼 식별정보를 표시하지 않는
 * 캐시는 넣지 않는다.
 */
const RENTAL_IDENTITY_QUERY_KEYS = [
  ["properties"],
  ["tenants"],
  ["users"],
  ["payments"],
  ["notifications"],
  ["contract-documents", "list"],
  ["alimtalks", "list"],
] as const;

// 계약서는 건물명·임차인 이름을 표시하는 목록과 상세만 다시 조회한다. 원본 파일을 다시 조회하면 원본 URL을 새로
// 발급해 보던 이미지의 확대·회전이 초기화되고, 검수 초안은 관리자가 입력한 값이라 식별정보가 바뀌어도 그대로다.
function isContractDocumentDetail(query: Query) {
  return query.queryKey[0] === "contract-documents" && query.queryKey[2] === "detail";
}

/** 건물·임차인을 고치거나 지운 뒤 다른 화면이 이전 식별정보를 보여 주지 않도록 관련 캐시를 무효화한다. */
export function invalidateRentalIdentityQueries(queryClient: QueryClient) {
  return Promise.all([
    ...RENTAL_IDENTITY_QUERY_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    queryClient.invalidateQueries({ predicate: isContractDocumentDetail }),
  ]);
}
