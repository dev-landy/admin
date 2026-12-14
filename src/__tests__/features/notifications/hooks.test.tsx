import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { dispatchNotifications, sendCustomNotification } from "@/features/notifications/api";
import { useDispatchNotifications, useSendCustomNotification } from "@/features/notifications/hooks";

jest.mock("@/features/notifications/api", () => ({ dispatchNotifications: jest.fn(), sendCustomNotification: jest.fn() }));

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  for (const key of [["notifications", "list"], ["notifications", "outbox"], ["users", 7, "fcm-tokens"], ["users", "list"]]) {
    client.setQueryData(key, { before: true });
  }
  return { client, wrapper };
}

beforeEach(() => jest.resetAllMocks());

test("Outbox 발송은 무효 토큰 정리를 반영하도록 사용자 캐시도 무효화한다", async () => {
  jest.mocked(dispatchNotifications).mockResolvedValue({ processed: 1, sent: 0, failed: 0, skipped: 1, alreadyClaimed: 0 });
  const { client, wrapper } = setup();
  const { result } = renderHook(() => useDispatchNotifications(), { wrapper });
  await act(() => result.current.mutateAsync(100));
  expect(client.getQueryState(["notifications", "outbox"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["users", 7, "fcm-tokens"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["users", "list"])?.isInvalidated).toBe(true);
  client.clear();
});

test.each([false, true])("커스텀 알림 발송 실패=%s에도 저장됐을 수 있는 알림·outbox와 사용자 캐시를 무효화한다", async (fails) => {
  if (fails) jest.mocked(sendCustomNotification).mockRejectedValue(new Error("response lost"));
  else jest.mocked(sendCustomNotification).mockResolvedValue({ notificationId: 1, sent: 1, failed: 0, skipped: 0, alreadyClaimed: 0 });
  const { client, wrapper } = setup();
  const { result } = renderHook(() => useSendCustomNotification(), { wrapper });
  await act(async () => {
    const sending = result.current.mutateAsync({ userId: 7, title: "점검", body: "안내" });
    if (fails) await expect(sending).rejects.toThrow("response lost");
    else await sending;
  });
  for (const key of [["notifications", "list"], ["notifications", "outbox"], ["users", 7, "fcm-tokens"], ["users", "list"]]) {
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  }
  client.clear();
});
