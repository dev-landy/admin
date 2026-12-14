import type { QueryClient } from "@tanstack/react-query";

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
  ["contract-documents"],
  ["alimtalks", "list"],
] as const;

/** 건물·임차인을 고치거나 지운 뒤 다른 화면이 이전 식별정보를 보여 주지 않도록 관련 캐시를 무효화한다. */
export function invalidateRentalIdentityQueries(queryClient: QueryClient) {
  return Promise.all(RENTAL_IDENTITY_QUERY_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
