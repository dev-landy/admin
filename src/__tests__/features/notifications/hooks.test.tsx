import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { dispatchNotifications, fetchOutbox, requeueOutbox, sendCustomNotification } from "@/features/notifications/api";
import {
  useDispatchNotifications, useIsSendingCustomNotification, useOutbox, useRequeueOutbox, useSendCustomNotification,
} from "@/features/notifications/hooks";

jest.mock("@/features/notifications/api", () => ({
  dispatchNotifications: jest.fn(), fetchOutbox: jest.fn(), requeueOutbox: jest.fn(), sendCustomNotification: jest.fn(),
}));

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

test("Outbox 발송·재대기 뒤에는 열려 있는 outbox 목록을 바로 다시 불러온다", async () => {
  jest.mocked(fetchOutbox).mockResolvedValue({ outboxes: [], page: 0, size: 20, totalElements: 0 });
  jest.mocked(dispatchNotifications).mockResolvedValue({ processed: 1, sent: 1, failed: 0, skipped: 0, alreadyClaimed: 0 });
  jest.mocked(requeueOutbox).mockResolvedValue();
  const { client, wrapper } = setup();
  const { result } = renderHook(() => ({
    outbox: useOutbox({ page: 0, size: 20 }), dispatch: useDispatchNotifications(), requeue: useRequeueOutbox(),
  }), { wrapper });
  await waitFor(() => expect(result.current.outbox.isSuccess).toBe(true));
  expect(fetchOutbox).toHaveBeenCalledTimes(1);

  await act(() => result.current.dispatch.mutateAsync(100));
  expect(fetchOutbox).toHaveBeenCalledTimes(2);
  await act(() => result.current.requeue.mutateAsync(5));
  expect(fetchOutbox).toHaveBeenCalledTimes(3);
  client.clear();
});

test("커스텀 알림 발송은 보낸 화면이 사라져도 응답을 받기 전까지 진행 중으로 알린다", async () => {
  let finish!: () => void;
  jest.mocked(sendCustomNotification).mockImplementation(() => new Promise((resolve) => {
    finish = () => resolve({ notificationId: 1, sent: 1, failed: 0, skipped: 0, alreadyClaimed: 0 });
  }));
  const { client, wrapper } = setup();
  const sender = renderHook(() => useSendCustomNotification(), { wrapper });
  let sending!: Promise<unknown>;
  act(() => { sending = sender.result.current.mutateAsync({ userId: 7, title: "점검", body: "안내" }); });
  await waitFor(() => expect(sendCustomNotification).toHaveBeenCalledTimes(1));
  sender.unmount();

  const watcher = renderHook(() => useIsSendingCustomNotification(), { wrapper });
  expect(watcher.result.current).toBe(true);
  await act(async () => { finish(); await sending; });
  await waitFor(() => expect(watcher.result.current).toBe(false));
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
