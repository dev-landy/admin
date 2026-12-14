import { isServer, QueryClient } from "@tanstack/react-query";
import { queryRetryDelay, shouldRetryQuery } from "./query-policy";

const STALE_TIME_MS = 60_000;

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_TIME_MS,
        retry: shouldRetryQuery,
        retryDelay: queryRetryDelay,
        refetchOnWindowFocus: false,
      },
      // 관리자 명령은 누른 화면에서 바로 보내거나 실패를 알린다. 연결이 끊겼다고 보류하면 화면을 떠난 뒤 연결이 돌아올
      // 때 보내져, 보내기 직전에 확인한 건물 정보나 발송 대상이 그사이 바뀌었을 수 있다.
      mutations: { networkMode: "always" },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

/**
 * Returns the QueryClient appropriate for the current environment.
 *
 * - Server: always a fresh client, so cached state never leaks across requests.
 * - Browser: a singleton, so re-renders / Suspense boundaries reuse one cache.
 *
 * This is the pattern recommended by the TanStack Query App Router guide.
 */
export function getQueryClient(): QueryClient {
  if (isServer) {
    return makeQueryClient();
  }
  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}
