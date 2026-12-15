import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { registerContractDocument, rejectContractDocument, retryContractStorage } from "@/features/contract-documents/api";
import {
  contractDocumentKeys, usePendingContractDocumentDecision, useRegisterContractDocument, useRejectContractDocument, useRetryContractStorage,
} from "@/features/contract-documents/hooks";
import { alimtalkKeys } from "@/features/alimtalk/hooks";
import { fetchNotifications, fetchOutbox } from "@/features/notifications/api";
import { notificationKeys, useNotifications, useOutbox } from "@/features/notifications/hooks";
import { paymentKeys } from "@/features/payments/hooks";
import { propertyKeys } from "@/features/properties/hooks";
import { tenantKeys } from "@/features/tenants/hooks";
import { userKeys } from "@/features/users/hooks";
import { VALUES } from "@/test-utils/contractDocumentFixtures";

jest.mock("@/features/contract-documents/api", () => ({
  registerContractDocument: jest.fn(), rejectContractDocument: jest.fn(), retryContractStorage: jest.fn(),
}));
jest.mock("@/features/notifications/api", () => ({ fetchNotifications: jest.fn(), fetchOutbox: jest.fn() }));
const mockRegister = jest.mocked(registerContractDocument);
const mockReject = jest.mocked(rejectContractDocument);
const mockStorageRetry = jest.mocked(retryContractStorage);
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}
beforeEach(() => jest.resetAllMocks());

// 원본 파일을 다시 조회하면 원본 URL을 새로 발급하고 보던 이미지의 확대·회전이 초기화된다.
const DOCUMENT_QUERY_KEYS = [
  contractDocumentKeys.list("PENDING", 1, 20), contractDocumentKeys.detail("document-1"), contractDocumentKeys.draft("document-1"),
];
const FILES_KEY = contractDocumentKeys.files("document-1");
// 화면이 실제로 조회하는 조건이 붙은 알림·발송 대기열 키다.
const NOTIFICATION_QUERY_KEYS = [
  notificationKeys.list({ page: 1, size: 20, userId: 1 }), notificationKeys.outbox({ page: 1, size: 20, notificationId: 5 }),
];

test.each([false, true])("등록은 응답 유실=%s여도 원본 파일을 빼고 계약서와 건물·임차인 식별정보 캐시를 무효화한다", async (fails) => {
  const { client, wrapper } = setup();
  const affectedKeys = [
    ...DOCUMENT_QUERY_KEYS, tenantKeys.detail(9), userKeys.detail(1), userKeys.fcmTokenPage(1, 1, 20), propertyKeys.user(1),
    paymentKeys.list({ page: 1, size: 20, userId: 1 }), ...NOTIFICATION_QUERY_KEYS, alimtalkKeys.list({ page: 1, size: 20, userId: 1 }),
  ];
  const keptKeys = [FILES_KEY, alimtalkKeys.templates];
  for (const key of [...affectedKeys, ...keptKeys]) client.setQueryData(key, { before: true });
  const values = { ...VALUES, propertyId: 2, propertyUpdate: { name: "새 건물 이름", address: null } };
  if (fails) mockRegister.mockRejectedValue(new Error("response lost"));
  else mockRegister.mockResolvedValue({ documentId: "document-1", status: "REGISTERED", tenantId: 9, uploadStatus: "COMPLETED" });
  const { result } = renderHook(() => useRegisterContractDocument("document-1"), { wrapper });
  await act(async () => {
    const request = result.current.mutateAsync(values);
    if (fails) await expect(request).rejects.toThrow("response lost");
    else await request;
  });
  expect(mockRegister).toHaveBeenCalledWith("document-1", values);
  for (const key of affectedKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of keptKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});

test.each([
  [true, false],
  [false, false],
  [true, true],
])("반려는 notifyUser=%s를 전송하고 응답 유실=%s여도 원본 파일을 빼고 계약서·알림·사용자 캐시를 무효화한다", async (notifyUser, fails) => {
  const { client, wrapper } = setup();
  const affectedKeys = [...DOCUMENT_QUERY_KEYS, ...NOTIFICATION_QUERY_KEYS, userKeys.detail(1), userKeys.fcmTokenPage(1, 1, 20)];
  const keptKeys = [FILES_KEY, tenantKeys.detail(9)];
  for (const key of [...affectedKeys, ...keptKeys]) client.setQueryData(key, { before: true });
  if (fails) mockReject.mockRejectedValue(new Error("response lost"));
  else mockReject.mockResolvedValue({ documentId: "document-1", status: "REJECTED", uploadStatus: "COMPLETED" });
  const { result } = renderHook(() => useRejectContractDocument("document-1"), { wrapper });
  await act(async () => {
    const request = result.current.mutateAsync({ reason: "DUPLICATE", notifyUser });
    if (fails) await expect(request).rejects.toThrow("response lost");
    else await request;
  });
  expect(mockReject).toHaveBeenCalledWith("document-1", { reason: "DUPLICATE", notifyUser });
  for (const key of affectedKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of keptKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});

// 요청을 보낸 화면을 떠난 뒤 같은 계약서를 다시 열어 그렸고, 구독을 시작하기 전에 응답이 온 경우다. act는 그리기와 구독을
// 한 번에 마치므로 밖에서 그리고, 그린 직후의 레이아웃 효과에서 응답을 돌려준다.
test.each(["등록", "반려"] as const)("%s 응답이 다시 연 화면을 그린 뒤 구독하기 전에 와도 응답 대기로 남지 않는다", async (action) => {
  const { client, wrapper } = setup();
  let respond!: () => void;
  const responded = new Promise<void>((resolve) => { respond = resolve; });
  mockRegister.mockImplementation(async () => {
    await responded;
    return { documentId: "document-1", status: "REGISTERED", tenantId: 9, uploadStatus: "COMPLETED" };
  });
  mockReject.mockImplementation(async () => {
    await responded;
    return { documentId: "document-1", status: "REJECTED", uploadStatus: "SUBMITTED" };
  });
  const { result, unmount } = renderHook(() => ({
    register: useRegisterContractDocument("document-1"), reject: useRejectContractDocument("document-1"),
  }), { wrapper });
  act(() => {
    if (action === "등록") result.current.register.mutate(VALUES);
    else result.current.reject.mutate({ reason: "DUPLICATE", notifyUser: false });
  });
  unmount();

  function PendingDecision() {
    return <>{usePendingContractDocumentDecision("document-1") ?? "없음"}</>;
  }
  function RespondAfterRender() {
    useLayoutEffect(() => respond(), []);
    return null;
  }
  const container = document.createElement("div");
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  const root = createRoot(container);
  try {
    root.render(<QueryClientProvider client={client}><PendingDecision /><RespondAfterRender /></QueryClientProvider>);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(client.isMutating()).toBe(0);
    expect(container.textContent).toBe("없음");
  } finally {
    root.unmount();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    client.clear();
  }
});

test.each(["등록", "반려"] as const)("%s 뒤에는 열려 있는 알림·발송 대기열 목록을 바로 다시 불러온다", async (action) => {
  const { client, wrapper } = setup();
  jest.mocked(fetchNotifications).mockResolvedValue({ notifications: [], page: 0, size: 20, totalElements: 0 });
  jest.mocked(fetchOutbox).mockResolvedValue({ outboxes: [], page: 0, size: 20, totalElements: 0 });
  mockRegister.mockResolvedValue({ documentId: "document-1", status: "REGISTERED", tenantId: 9, uploadStatus: "COMPLETED" });
  mockReject.mockResolvedValue({ documentId: "document-1", status: "REJECTED", uploadStatus: "COMPLETED" });
  const { result } = renderHook(() => ({
    notifications: useNotifications({ page: 1, size: 20, userId: 1 }), outbox: useOutbox({ page: 1, size: 20, notificationId: 5 }),
    register: useRegisterContractDocument("document-1"), reject: useRejectContractDocument("document-1"),
  }), { wrapper });
  await waitFor(() => expect(result.current.notifications.isSuccess && result.current.outbox.isSuccess).toBe(true));

  await act(async () => {
    if (action === "등록") await result.current.register.mutateAsync(VALUES);
    else await result.current.reject.mutateAsync({ reason: "DUPLICATE", notifyUser: true });
  });
  await waitFor(() => expect(fetchNotifications).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(fetchOutbox).toHaveBeenCalledTimes(2));
  client.clear();
});

test.each([false, true])("미완료 작업 회수 실패 여부=%s에서도 영향받은 캐시를 갱신하고 POST를 자동 재시도하지 않는다", async (fails) => {
  const { client, wrapper } = setup();
  // 앱의 기본 재시도 설정이 있어도 응답 유실 후 전역 회수를 반복하면 안 된다.
  client.setDefaultOptions({ queries: { retry: false }, mutations: { retry: 2, retryDelay: 0 } });
  const affectedKeys = ["contract-documents", "tenants", "users", "properties", "payments", "notifications"];
  for (const key of affectedKeys) client.setQueryData([key, "recovery-test"], { before: true });
  if (fails) mockStorageRetry.mockRejectedValue(new Error("response lost"));
  else mockStorageRetry.mockResolvedValue({ attempted: 0 });
  const { result } = renderHook(() => useRetryContractStorage(), { wrapper });
  await act(async () => {
    if (fails) await expect(result.current.mutateAsync()).rejects.toThrow("response lost");
    else await result.current.mutateAsync();
  });
  expect(mockStorageRetry).toHaveBeenCalledTimes(1);
  for (const key of affectedKeys) expect(client.getQueryState([key, "recovery-test"])?.isInvalidated).toBe(true);
  client.clear();
});
