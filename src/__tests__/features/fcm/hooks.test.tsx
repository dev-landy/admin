import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { sendToToken } from "@/features/fcm/api";
import { useSendToToken } from "@/features/fcm/hooks";

jest.mock("@/features/fcm/api", () => ({ sendToToken: jest.fn() }));
const mockSend = jest.mocked(sendToToken);

beforeEach(() => jest.resetAllMocks());

test.each([
  ["성공", () => mockSend.mockResolvedValue({ messageId: "message-1" })],
  ["실패", () => mockSend.mockRejectedValue(new Error("push failed"))],
] as const)("테스트 발송 %s 뒤에도 서버가 먼저 저장한 알림이 보이도록 알림 목록만 새로 고친다", async (_, arrange) => {
  arrange();
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidate = jest.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useSendToToken(), { wrapper });

  await act(async () => {
    await result.current.mutateAsync({ fcmTokenId: 7, title: "제목", body: "본문" }).catch(() => undefined);
  });

  expect(mockSend).toHaveBeenCalledWith({ fcmTokenId: 7, title: "제목", body: "본문" });
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications", "list"] });
});
