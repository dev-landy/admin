import "@/test-utils/antd";

import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { App, ConfigProvider } from "antd";

import { deleteUser, updateUserRole } from "@/features/users/api";
import { userKeys, useDeleteUser, useUpdateUserRole } from "@/features/users/hooks";
import { deleteTenant, updateTenant } from "@/features/tenants/api";
import { tenantKeys, useDeleteTenant, useUpdateTenant } from "@/features/tenants/hooks";
import { deleteProperty, fetchUserProperties, updateProperty } from "@/features/properties/api";
import { useDeleteProperty, useUpdateProperty } from "@/features/properties/hooks";
import { fetchAlimtalkTemplates, sendTestAlimtalk, updateAlimtalkTemplate, syncAlimtalkTemplate } from "@/features/alimtalk/api";
import { alimtalkKeys, useUpdateAlimtalkTemplate, useSyncAlimtalkTemplate } from "@/features/alimtalk/hooks";
import { AlimtalkTestSendModal } from "@/features/alimtalk/components/AlimtalkTestSendModal";
import { registerContractDocument } from "@/features/contract-documents/api";
import { contractDocumentKeys, useRegisterContractDocument } from "@/features/contract-documents/hooks";
import { VALUES } from "@/test-utils/contractDocumentFixtures";

jest.mock("@/features/users/api", () => ({ deleteUser: jest.fn(), updateUserRole: jest.fn() }));
jest.mock("@/features/tenants/api", () => ({ updateTenant: jest.fn(), deleteTenant: jest.fn() }));
jest.mock("@/features/properties/api", () => ({ fetchUserProperties: jest.fn(), updateProperty: jest.fn(), deleteProperty: jest.fn() }));
jest.mock("@/features/contract-documents/api", () => ({ registerContractDocument: jest.fn() }));
jest.mock("@/features/alimtalk/api", () => ({
  fetchAlimtalkTemplates: jest.fn(), sendTestAlimtalk: jest.fn(),
  updateAlimtalkTemplate: jest.fn(), syncAlimtalkTemplate: jest.fn(),
}));
import { approvedAlimtalkTemplate as template } from "@/test-utils/alimtalk";

test("권한·임차인 변경은 영향받은 상세와 목록을 한 번씩 재조회하고 비활성 캐시도 무효화한다", async () => {
  jest.mocked(updateUserRole).mockResolvedValue(undefined);
  jest.mocked(updateTenant).mockResolvedValue(undefined);

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const activeKeys = [userKeys.detail(1), userKeys.list({ page: 1, size: 20 }), tenantKeys.detail(2), tenantKeys.list({ page: 1, size: 20 }), ["properties", "user", 1]];
  const inactiveKeys = [
    userKeys.detail(3), tenantKeys.detail(4), ["properties", "user", 5], ["payments", "list"],
    ["notifications", "list"], ["contract-documents", "list"], alimtalkKeys.list({ userId: 1 }),
  ];
  const unrelatedKey = alimtalkKeys.templates;
  const fetches = activeKeys.map(() => jest.fn(async () => ({ refreshed: true })));
  const observers = activeKeys.map((queryKey, index) => new QueryObserver(client, {
    queryKey,
    queryFn: fetches[index],
    initialData: { refreshed: false },
  }));
  const unsubscribe = observers.map((observer) => observer.subscribe(() => {}));
  for (const key of [...inactiveKeys, unrelatedKey]) client.setQueryData(key, { refreshed: false });
  const roleHook = renderHook(() => useUpdateUserRole(1), { wrapper });
  const tenantHook = renderHook(() => useUpdateTenant(2), { wrapper });

  try {
    await act(() => roleHook.result.current.mutateAsync("ADMIN"));
    expect(fetches.map((fetch) => fetch.mock.calls.length)).toEqual([1, 1, 0, 0, 0]);
    expect(client.getQueryState(inactiveKeys[0])?.isInvalidated).toBe(true);
    expect(client.getQueryState(inactiveKeys[1])?.isInvalidated).toBe(false);

    fetches.forEach((fetch) => fetch.mockClear());
    await act(() => tenantHook.result.current.mutateAsync({ dueAlimtalkEnabled: true }));
    expect(fetches.map((fetch) => fetch.mock.calls.length)).toEqual([1, 1, 1, 1, 1]);
    for (const key of inactiveKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(client.getQueryState(unrelatedKey)?.isInvalidated).toBe(false);
  } finally {
    roleHook.unmount();
    tenantHook.unmount();
    unsubscribe.forEach((stop) => stop());
    client.clear();
  }
});

test.each([false, true])("계약서 등록은 응답 유실=%s여도 열린 목록·상세·초안·식별정보를 한 번씩 재조회하고 원본 파일은 다시 받지 않는다", async (fails) => {
  if (fails) jest.mocked(registerContractDocument).mockRejectedValueOnce(new Error("response lost"));
  else jest.mocked(registerContractDocument).mockResolvedValueOnce({ documentId: "document-1", status: "REGISTERED", tenantId: 9, uploadStatus: "COMPLETED" });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const activeKeys = [
    contractDocumentKeys.list("PENDING", 1, 20), contractDocumentKeys.detail("document-1"), contractDocumentKeys.draft("document-1"),
    ["properties", "user", 1], tenantKeys.detail(9), contractDocumentKeys.files("document-1"),
  ];
  const fetches = activeKeys.map(() => jest.fn(async () => ({ refreshed: true })));
  const unsubscribe = activeKeys.map((queryKey, index) => new QueryObserver(client, {
    queryKey, queryFn: fetches[index], initialData: { refreshed: false },
  }).subscribe(() => {}));
  const hook = renderHook(() => useRegisterContractDocument("document-1"), { wrapper });
  try {
    await act(async () => {
      const request = hook.result.current.mutateAsync(VALUES);
      if (fails) await expect(request).rejects.toThrow("response lost");
      else await request;
    });
    expect(fetches.map((fetch) => fetch.mock.calls.length)).toEqual([1, 1, 1, 1, 1, 0]);
  } finally {
    hook.unmount(); unsubscribe.forEach((stop) => stop()); client.clear();
  }
});

test.each(["save", "sync"] as const)("알림톡 %s는 반환 승인 정보를 같은 캐시에 반영하고 활성 목록을 한 번 재조회한다", async (operation) => {
  const saved = { ...template, title: "갱신된 제목" };
  jest.mocked(updateAlimtalkTemplate).mockResolvedValue(saved);
  jest.mocked(syncAlimtalkTemplate).mockResolvedValue(saved);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const fetchTemplates = jest.fn(async () => ({ templates: [saved] }));
  const observer = new QueryObserver(client, {
    queryKey: alimtalkKeys.templates, queryFn: fetchTemplates, initialData: { templates: [template] },
  });
  const unsubscribe = observer.subscribe(() => {});
  client.setQueryData(alimtalkKeys.list({ userId: 1 }), { unchanged: true });
  const hook = renderHook(() => ({ save: useUpdateAlimtalkTemplate(), sync: useSyncAlimtalkTemplate() }), { wrapper });
  try {
    await act(() => operation === "save"
      ? hook.result.current.save.mutateAsync({ type: "DUE", body: { enabled: true } })
      : hook.result.current.sync.mutateAsync("DUE"));
    expect(fetchTemplates).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(alimtalkKeys.templates)).toEqual({ templates: [saved] });
    expect(client.getQueryState(alimtalkKeys.list({ userId: 1 }))?.isInvalidated).toBe(false);
  } finally {
    hook.unmount(); unsubscribe(); client.clear();
  }
});

test("same-ID 갱신 400 뒤 무효화된 승인 정보를 재조회하고 열려 있는 테스트 발송을 차단한다", async () => {
  const invalidated = {
    ...template, sendable: false, syncRequired: true, form: null, content: null, title: null,
    subtitle: null, status: null, variableNames: [], buttons: [], quickReplies: [],
  };
  const failure = Object.assign(new Error("Unsupported template form"), { response: { status: 400 } });
  jest.mocked(syncAlimtalkTemplate).mockRejectedValueOnce(failure);
  jest.mocked(fetchAlimtalkTemplates).mockResolvedValueOnce({ templates: [invalidated] });
  jest.mocked(fetchAlimtalkTemplates).mockClear();
  jest.mocked(sendTestAlimtalk).mockClear();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  client.setQueryData(alimtalkKeys.templates, { templates: [template] });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useSyncAlimtalkTemplate(), { wrapper });
  const modal = render(<ConfigProvider theme={{ token: { motion: false } }}><App>
    <AlimtalkTestSendModal open onClose={jest.fn()} />
  </App></ConfigProvider>, { wrapper });

  try {
    expect(screen.getByRole("button", { name: "발송" })).toBeEnabled();
    await act(async () => {
      await expect(hook.result.current.mutateAsync("DUE")).rejects.toBe(failure);
    });
    expect(fetchAlimtalkTemplates).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(alimtalkKeys.templates)).toEqual({ templates: [invalidated] });
    await waitFor(() => expect(screen.getByRole("button", { name: "발송" })).toBeDisabled());
    expect(screen.getByText("저장된 승인 정보가 필요합니다")).toBeInTheDocument();
    expect(screen.queryByText(template.content!)).not.toBeInTheDocument();
    expect(sendTestAlimtalk).not.toHaveBeenCalled();
  } finally {
    modal.unmount(); hook.unmount(); client.clear();
  }
});

test("유저 삭제는 함께 삭제된 도메인 캐시를 무효화하고 공용 설정은 유지한다", async () => {
  jest.mocked(deleteUser).mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const affectedKeys = [
    userKeys.detail(1), userKeys.fcmTokenPage(1, 1, 20), userKeys.tenantPage(1, 1, 20),
    ["properties", "user", 1], tenantKeys.detail(2), ["payments", "list"], ["payments", "duplicates"],
    ["notifications", "list"], ["notifications", "outbox"], ["contract-documents", "list"],
    ["contract-documents", "document-1", "files"], alimtalkKeys.list({ userId: 1 }),
  ];
  const independentKeys = [alimtalkKeys.templates, ["release-policies"], ["batch", "schedules"]];
  for (const key of [...affectedKeys, ...independentKeys]) client.setQueryData(key, { before: true });
  const hook = renderHook(() => useDeleteUser(), { wrapper });

  try {
    await act(() => hook.result.current.mutateAsync(1));
    expect(deleteUser).toHaveBeenCalledWith(1);
    for (const key of affectedKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    for (const key of independentKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  } finally {
    hook.unmount();
    client.clear();
  }
});

type Wrapper = ({ children }: { children: ReactNode }) => ReactNode;
const identityChanges: [string, (wrapper: Wrapper) => Promise<void>][] = [
  ["건물 수정", async (wrapper) => {
    const { result, unmount } = renderHook(() => useUpdateProperty(), { wrapper });
    await act(() => result.current.mutateAsync({ propertyId: 1, userId: 1, shown: { name: "이전 이름" }, body: { name: "새 이름" }, isCurrent: () => true }));
    unmount();
  }],
  ["건물 삭제", async (wrapper) => {
    const { result, unmount } = renderHook(() => useDeleteProperty(), { wrapper });
    await act(() => result.current.mutateAsync(1));
    unmount();
  }],
  ["임차인 수정", async (wrapper) => {
    const { result, unmount } = renderHook(() => useUpdateTenant(2), { wrapper });
    await act(() => result.current.mutateAsync({ name: "새 이름" }));
    unmount();
  }],
  ["임차인 삭제", async (wrapper) => {
    const { result, unmount } = renderHook(() => useDeleteTenant(), { wrapper });
    await act(() => result.current.mutateAsync(2));
    unmount();
  }],
];

test.each(identityChanges)("%s는 건물·임차인 식별정보를 표시하는 다른 도메인 캐시도 무효화한다", async (_label, change) => {
  jest.mocked(fetchUserProperties).mockResolvedValue({ properties: [
    { propertyId: 1, name: "이전 이름", activeTenantCount: 0, createdAt: "2026-01-01", updatedAt: "2026-01-01" },
  ] });
  jest.mocked(updateProperty).mockResolvedValue({ propertyId: 1, userId: 1, name: "새 이름" });
  jest.mocked(deleteProperty).mockResolvedValue(undefined);
  jest.mocked(deleteTenant).mockResolvedValue(undefined);
  jest.mocked(updateTenant).mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const affectedKeys = [
    ["properties", "list", {}], tenantKeys.detail(2), userKeys.detail(1), ["payments", "list"],
    ["notifications", "list"], ["contract-documents", "list"], ["contract-documents", "document-1", "detail"],
    alimtalkKeys.list({ userId: 1 }),
  ];
  // 원본 파일을 다시 조회하면 보던 이미지의 확대·회전이 초기화되고, 검수 초안은 식별정보가 바뀌어도 그대로다.
  const independentKeys = [
    alimtalkKeys.templates, ["batch", "schedules"],
    ["contract-documents", "document-1", "files"], ["contract-documents", "document-1", "draft"],
  ];
  for (const key of [...affectedKeys, ...independentKeys]) client.setQueryData(key, { before: true });

  try {
    await change(wrapper);
    for (const key of affectedKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    for (const key of independentKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  } finally {
    client.clear();
  }
});
