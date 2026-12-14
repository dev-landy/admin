import "@/test-utils/antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ContractDocumentsPage from "@/app/(admin)/contract-documents/page";
import { useContractDocuments } from "@/features/contract-documents/hooks";
import { DOCUMENT } from "@/test-utils/contractDocumentFixtures";
import { App, ConfigProvider } from "antd";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fetchTenants } from "@/features/tenants/api";
import { useAdminViewport } from "@/components/useAdminViewport";

let mockQuery = "page=2&size=50";
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockRouter = { push: mockPush, replace: mockReplace };
jest.mock("next/navigation", () => ({ useRouter: () => mockRouter, useSearchParams: () => new URLSearchParams(mockQuery) }));
jest.mock("@/features/contract-documents/hooks", () => ({ useContractDocuments: jest.fn() }));
jest.mock("@/features/contract-documents/components/ContractStorageRetriesButton", () => ({ ContractStorageRetriesButton: () => null }));
jest.mock("@/features/contract-documents/api", () => ({ fetchContractDocuments: jest.fn() }));
jest.mock("@/components/useAdminViewport", () => ({ useAdminViewport: jest.fn() }));
jest.mock("@/features/users/api", () => ({ fetchUser: jest.fn(async (userId: number) => ({ userId, email: `user${userId}@example.com` })), fetchUsers: jest.fn(async ({ keyword, userId }: { keyword?: string; userId?: number }) => ({ users: [7, 12, 19].filter((id) => userId !== undefined ? id === userId : !keyword || String(id) === keyword).map((userId) => ({ userId, email: `user${userId}@example.com`, phone: "010-****-1234" })) })) }));
jest.mock("@/features/tenants/api", () => ({ fetchTenant: jest.fn(async (tenantId: number) => ({ tenantId, name: "임차인", roomNumber: "101" })), fetchTenants: jest.fn(async () => ({ tenants: [] })) }));
jest.mock("@/features/properties/api", () => ({ fetchProperties: jest.fn(async ({ propertyId, userId }: { propertyId?: number; userId?: number }) => ({ properties: propertyId ? [{ propertyId, userId, name: "신관", address: null }] : [] })) }));
const useDocuments = jest.mocked(useContractDocuments);
const emptyFilters = { userId: undefined, propertyId: undefined, tenantId: undefined, uploadId: undefined, documentStatus: undefined, createdFrom: undefined, createdTo: undefined, updatedFrom: undefined, updatedTo: undefined };
function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<ContractDocumentsPage />, { wrapper: ({ children }) => <QueryClientProvider client={client}><ConfigProvider theme={{ token: { motion: false } }}><App>{children}</App></ConfigProvider></QueryClientProvider> });
}
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useAdminViewport).mockReturnValue("wide");
  mockQuery = "page=2&size=50";
  useDocuments.mockReturnValue({ data: { documents: [DOCUMENT], page: 1, size: 50, totalElements: 51 }, isLoading: false, error: null, refetch: jest.fn(), isRefetching: false } as unknown as ReturnType<typeof useContractDocuments>);
});

test.each(["wide", "compact"] as const)("%s 상태 열에서 전체·등록 완료·반려를 서버 필터로 적용하고 검색 범위를 보존한다", async (viewport) => {
  jest.mocked(useAdminViewport).mockReturnValue(viewport);
  mockQuery = "status=completed&page=2&size=50&userId=12&propertyId=8&sort=createdAt%2Cdesc&updatedFrom=2026-10-01";
  const view = renderPage();
  for (const [label, documentStatus] of [["반려", "REJECTED"], ["등록 완료", "REGISTERED"], ["전체", undefined]] as const) {
    fireEvent.click(within(screen.getByRole("columnheader", { name: /상태/ })).getByLabelText("계약서 상태 필터 열기"));
    const select = await screen.findByRole("combobox", { name: "계약서 상태 필터" });
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByText(label, { selector: ".ant-select-item-option-content" }));
    const params = new URLSearchParams(mockPush.mock.calls.at(-1)[0]);
    expect(Object.fromEntries(params)).toEqual({
      status: "completed", page: "1", size: "50", userId: "12", propertyId: "8",
      sort: "createdAt,desc", updatedFrom: "2026-10-01", ...(documentStatus ? { documentStatus } : {}),
    });
    mockQuery = params.toString();
    view.rerender(<ContractDocumentsPage />);
    expect(useDocuments).toHaveBeenLastCalledWith("COMPLETED", 1, 50, {
      ...emptyFilters, userId: 12, propertyId: 8, sort: "createdAt,desc", updatedFrom: "2026-10-01", documentStatus,
    });
  }
});

test("작은 화면의 상세 조건도 전체·등록 완료·반려를 제공하고 전체 선택은 상태 조건을 해제한다", async () => {
  jest.mocked(useAdminViewport).mockReturnValue("mobile");
  mockQuery = "status=completed&page=2&size=50&documentStatus=REGISTERED";
  const view = renderPage();
  expect(screen.queryByLabelText("계약서 상태 필터 열기")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("상세 조건 펼치기"));
  const select = screen.getByRole("combobox", { name: "상태" });
  expect(select.closest(".ant-select")).toHaveTextContent("등록 완료");
  fireEvent.mouseDown(select);
  fireEvent.click(await screen.findByText("반려", { selector: ".ant-select-item-option-content" }));
  fireEvent.click(screen.getByRole("button", { name: "조회" }));
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  expect(new URLSearchParams(mockPush.mock.calls.at(-1)[0]).get("documentStatus")).toBe("REJECTED");
  mockQuery = mockPush.mock.calls.at(-1)[0].slice(1);
  view.rerender(<ContractDocumentsPage />);
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "상태" }));
  fireEvent.click(await screen.findByText("전체", { selector: ".ant-select-item-option-content" }));
  fireEvent.click(screen.getByRole("button", { name: "조회" }));
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(2));
  expect(Object.fromEntries(new URLSearchParams(mockPush.mock.calls.at(-1)[0]))).toEqual({ status: "completed", page: "1", size: "50" });
});

test("작은 화면의 카드도 표의 열 제목처럼 건물이 제출 대상임을 밝힌다", () => {
  jest.mocked(useAdminViewport).mockReturnValue("mobile");
  renderPage();
  const card = screen.getByRole("article", { name: `계약서 ${DOCUMENT.documentId}` });
  expect(within(card).getByText("제출 대상")).toBeInTheDocument();
});

test("검수 링크에 원래 목록 페이지와 행 수를 전달한다", () => {
  renderPage();
  expect(useDocuments).toHaveBeenCalledWith("PENDING", 2, 50, emptyFilters);
  fireEvent.click(screen.getByRole("button", { name: "검수" }));
  const url = new URL(mockPush.mock.calls[0][0], "https://admin.test");
  expect(url.searchParams.get("returnTo")).toBe("/contract-documents?page=2&size=50");
  expect(url.searchParams.get("position")).toBe("0");
});

test("완료 상세의 링크도 탭·페이지·행 수를 그대로 전달한다", () => {
  mockQuery = "status=completed&page=2&size=50";
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "열람" }));
  const url = new URL(mockPush.mock.calls[0][0], "https://admin.test");
  expect(url.searchParams.get("returnTo")).toBe("/contract-documents?status=completed&page=2&size=50");
});

test("처리로 원래 페이지가 사라지면 다른 목록 쿼리를 유지하며 유효 페이지로 보정한다", async () => {
  mockQuery = "status=completed&page=3&size=50&uploadId=upload-1";
  useDocuments.mockReturnValue({ data: { documents: [], page: 2, size: 50, totalElements: 51 }, isLoading: false, error: null, refetch: jest.fn(), isRefetching: false } as unknown as ReturnType<typeof useContractDocuments>);
  renderPage();
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/contract-documents?status=completed&page=2&size=50&uploadId=upload-1"));
});

test("목록 조회 실패에서는 총 건수를 0으로 간주해 페이지를 초기화하지 않는다", () => {
  useDocuments.mockReturnValue({ data: undefined, isLoading: false, error: new Error("failed"), refetch: jest.fn(), isRefetching: false } as unknown as ReturnType<typeof useContractDocuments>);
  renderPage();
  expect(screen.getByText("계약서 목록을 불러오지 못했습니다.")).toBeInTheDocument();
  expect(mockReplace).not.toHaveBeenCalled();
});

test("계약서 서버 필터와 전체 건수를 상세 검수 링크의 복귀 경로까지 보존한다", async () => {
  const uploadId = "11111111-1111-1111-1111-111111111111";
  mockQuery = `page=2&size=50&userId=12&propertyId=8&uploadId=${uploadId}&createdFrom=2026-10-01&createdTo=2026-10-05`;
  renderPage();
  expect(useDocuments).toHaveBeenLastCalledWith("PENDING", 2, 50, { ...emptyFilters, userId: 12, propertyId: 8, uploadId, createdFrom: "2026-10-01", createdTo: "2026-10-05" });
  expect(screen.getByText("총 51건")).toBeVisible();
  // 대기 문서는 아직 등록 임차인이 없으므로 대기 탭은 임차인 조건을 받지 않는다.
  expect(screen.queryByRole("combobox", { name: "임차인" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "검수" }));
  const detail = new URL(mockPush.mock.calls[0][0], "https://admin.test");
  expect(detail.searchParams.get("returnTo")).toBe(`/contract-documents?${mockQuery}`);
});

test("계약서 조회 전 임대인·건물을 바꾸면 이전 관계를 해제하고 선택 중인 새 범위에서 임차인을 찾는다", async () => {
  mockQuery = "status=completed&page=2&size=50&userId=7&propertyId=8&tenantId=12";
  renderPage();
  const user = screen.getByRole("combobox", { name: "유저" });
  fireEvent.mouseDown(user); fireEvent.change(user, { target: { value: "19" } });
  fireEvent.click(await screen.findByText("user19@example.com · 010-****-1234 · #19", { selector: ".ant-select-item-option-content" }));
  await waitFor(() => expect(user.closest(".ant-select")).toHaveTextContent("user19@example.com"));
  const tenant = screen.getByRole("combobox", { name: "임차인" });
  fireEvent.mouseDown(tenant);
  await waitFor(() => expect(fetchTenants).toHaveBeenLastCalledWith({ page: 1, size: 20, userId: 19, propertyId: undefined, keyword: undefined }));
  fireEvent.click(screen.getByRole("button", { name: "조회" }));
  await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith("?status=completed&page=1&size=50&userId=19"));

  const property = screen.getByRole("combobox", { name: "건물" });
  fireEvent.mouseDown(property); fireEvent.change(property, { target: { value: "21" } });
  fireEvent.click(await screen.findByText("#21 · 신관", { selector: ".ant-select-item-option-content" }));
  fireEvent.mouseDown(tenant);
  await waitFor(() => expect(fetchTenants).toHaveBeenLastCalledWith({ page: 1, size: 20, userId: 19, propertyId: 21, keyword: undefined }));
  fireEvent.click(screen.getByRole("button", { name: "조회" }));
  await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith("?status=completed&page=1&size=50&userId=19&propertyId=21"));
});

test("대기 목록 주소에 직접 들어온 완료 전용 조건은 조회와 적용한 필터에 쓰지 않는다", () => {
  mockQuery = "page=1&size=50&userId=12&tenantId=9&documentStatus=REGISTERED&updatedFrom=2026-10-04&updatedTo=2026-10-05";
  renderPage();
  expect(useDocuments).toHaveBeenLastCalledWith("PENDING", 1, 50, { ...emptyFilters, userId: 12 });
  const summary = screen.getByRole("status", { name: "적용한 필터" });
  expect(within(summary).getByText("유저: #12")).toBeInTheDocument();
  expect(within(summary).queryByText(/임차인|상태|완료/)).not.toBeInTheDocument();
});

test("완료에서 대기 탭으로 바꿀 때 임차인 등 완료 전용 조건을 지우고 사용자·건물·요청 기간을 유지한다", () => {
  mockQuery = "status=completed&page=2&size=50&userId=12&propertyId=8&tenantId=30&createdFrom=2026-10-01&documentStatus=REJECTED&updatedFrom=2026-10-04&updatedTo=2026-10-05";
  const view = renderPage();
  fireEvent.click(screen.getByRole("radio", { name: "검수 대기" }));
  const query = new URLSearchParams(mockPush.mock.calls[0][0]);
  expect(Object.fromEntries(query)).toEqual({ size: "50", userId: "12", propertyId: "8", createdFrom: "2026-10-01" });
  mockQuery = query.toString(); view.rerender(<ContractDocumentsPage />);
  expect(useDocuments).toHaveBeenLastCalledWith("PENDING", 1, 50, { ...emptyFilters, userId: 12, propertyId: 8, createdFrom: "2026-10-01" });
});
