import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import type { ReactNode } from "react";
import { sendToToken } from "@/features/fcm/api";
import { useSendToToken } from "@/features/fcm/hooks";
import { userKeys } from "@/features/users/hooks";

jest.mock("@/features/fcm/api", () => ({ ...jest.requireActual("@/features/fcm/api"), sendToToken: jest.fn() }));
const mockSend = jest.mocked(sendToToken);
const REQUEST = { fcmTokenId: 7, expectedUserId: 77, title: "제목", body: "본문" };

function problem(type: string, status: number, detail: string): AxiosError {
  return new AxiosError("request failed", undefined, undefined, undefined, {
    data: { type, title: "Problem", status, detail },
    status,
    statusText: "Problem",
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

function renderSendHook() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidate = jest.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useSendToToken(), { wrapper });
  return { client, invalidate, result };
}

beforeEach(() => jest.resetAllMocks());

test.each([
  ["성공", () => mockSend.mockResolvedValue({ messageId: "message-1" })],
  ["실패", () => mockSend.mockRejectedValue(new Error("push failed"))],
  ["푸시 실패 응답", () => mockSend.mockRejectedValue(problem("/problems/fcm-failed", 502, "FCM 메시지 발송에 실패했습니다."))],
] as const)("테스트 발송 %s 뒤에도 서버가 먼저 저장한 알림이 보이도록 알림 목록만 새로 고친다", async (_, arrange) => {
  arrange();
  const { invalidate, result } = renderSendHook();

  await act(async () => {
    await result.current.mutateAsync(REQUEST).catch(() => undefined);
  });

  expect(mockSend).toHaveBeenCalledWith(REQUEST);
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications", "list"] });
});

test("확인한 유저의 토큰이 아니라고 거절되면 그 유저의 등록 기기 목록을 다시 불러온다", async () => {
  mockSend.mockRejectedValue(problem("/problems/fcm-token-not-found", 404, "FCM 토큰을 찾을 수 없습니다."));
  const { client, invalidate, result } = renderSendHook();
  // FCM 화면과 사용자 상세가 쓰는 등록 기기 목록 키다.
  const confirmedUserTokens = userKeys.fcmTokenPage(77, 1, 20, { fcmTokenId: undefined });
  const otherUserTokens = userKeys.fcmTokenPage(78, 1, 20, {});
  client.setQueryData(confirmedUserTokens, { fcmTokens: [] });
  client.setQueryData(otherUserTokens, { fcmTokens: [] });

  await act(async () => {
    await expect(result.current.mutateAsync(REQUEST)).rejects.toBeInstanceOf(AxiosError);
  });

  expect(client.getQueryState(confirmedUserTokens)?.isInvalidated).toBe(true);
  expect(client.getQueryState(otherUserTokens)?.isInvalidated).toBe(false);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications", "list"] });
});
