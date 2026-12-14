import { AxiosError } from "axios";

export type ProblemDetail = {
  type: string;
  title: string;
  status: number;
  detail: string;
};

export function parseProblemDetail(error: unknown): ProblemDetail | null {
  if (!(error instanceof AxiosError)) return null;
  const data = error.response?.data;
  if (
    data &&
    typeof data === "object" &&
    typeof (data as Record<string, unknown>).type === "string" &&
    typeof (data as Record<string, unknown>).title === "string" &&
    typeof (data as Record<string, unknown>).status === "number" &&
    typeof (data as Record<string, unknown>).detail === "string"
  ) {
    return data as ProblemDetail;
  }
  return null;
}

/**
 * 서버가 요청을 처리했는지 알 수 없는 오류인지 본다. 응답을 받지 못했거나 5xx면 저장이 끝난 뒤 응답만 실패했을 수 있다.
 * 4xx는 본문 형식과 상관없이 서버가 요청을 거절한 응답이다.
 */
export function isOutcomeUnknown(error: unknown): boolean {
  if (!(error instanceof AxiosError)) return true;
  const status = error.response?.status;
  return status === undefined || status >= 500;
}
