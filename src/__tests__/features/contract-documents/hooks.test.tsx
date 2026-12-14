import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { registerContractDocument, rejectContractDocument, retryContractStorage } from "@/features/contract-documents/api";
import { contractDocumentKeys, useRegisterContractDocument, useRejectContractDocument, useRetryContractStorage } from "@/features/contract-documents/hooks";
import { VALUES } from "@/test-utils/contractDocumentFixtures";

jest.mock("@/features/contract-documents/api", () => ({
  registerContractDocument: jest.fn(), rejectContractDocument: jest.fn(), retryContractStorage: jest.fn(),
}));
const mockRegister = jest.mocked(registerContractDocument);
const mockReject = jest.mocked(rejectContractDocument);
const mockStorageRetry = jest.mocked(retryContractStorage);
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}
beforeEach(() => jest.resetAllMocks());

test("등록 후 계약서와 임차인·유저·건물·납부·알림 캐시를 모두 무효화한다", async () => {
  const { client, wrapper } = setup();
  const invalidate = jest.spyOn(client, "invalidateQueries");
  const values = { ...VALUES, newProperty: { name: "새 건물", address: null } };
  mockRegister.mockResolvedValue({ documentId: "document-1", status: "REGISTERED", tenantId: 9, uploadStatus: "REGISTERED" });
  const { result } = renderHook(() => useRegisterContractDocument(), { wrapper });
  await act(() => result.current.mutateAsync({ documentId: "document-1", values }));
  expect(mockRegister).toHaveBeenCalledWith("document-1", values);
  for (const key of ["contract-documents", "tenants", "users", "properties", "payments", "notifications"]) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
  }
  client.clear();
});

test.each([true, false])("반려는 notifyUser=%s를 전송하고 계약서·알림·사용자 캐시를 무효화한다", async (notifyUser) => {
  const { client, wrapper } = setup();
  const invalidate = jest.spyOn(client, "invalidateQueries");
  mockReject.mockResolvedValue({ documentId: "document-1", status: "REJECTED", uploadStatus: "COMPLETED" });
  const { result } = renderHook(() => useRejectContractDocument(), { wrapper });
  await act(() => result.current.mutateAsync({ documentId: "document-1", reason: "DUPLICATE", notifyUser }));
  expect(mockReject).toHaveBeenCalledWith("document-1", { reason: "DUPLICATE", notifyUser });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: contractDocumentKeys.all });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications"] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["users"] });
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
