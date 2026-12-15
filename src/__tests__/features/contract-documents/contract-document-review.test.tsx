import "@/test-utils/antd";
import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App, ConfigProvider, Grid } from "antd";
import { useAdminViewport } from "@/components/useAdminViewport";
jest.mock("@/components/useAdminViewport", () => ({ useAdminViewport: jest.fn() }));
import { AxiosError, AxiosHeaders } from "axios";
import { ContractDocumentReview } from "@/features/contract-documents/components/ContractDocumentReview";
import { contractDocumentKeys } from "@/features/contract-documents/hooks";
import {
  fetchContractDocument, fetchContractDocumentDraft, fetchContractDocumentFiles, fetchContractDocuments,
  registerContractDocument, rejectContractDocument,
} from "@/features/contract-documents/api";
import { fetchTenant, updateTenant } from "@/features/tenants/api";
import { tenantKeys } from "@/features/tenants/hooks";
import { fetchUserProperties, updateProperty } from "@/features/properties/api";
import { propertyKeys } from "@/features/properties/hooks";
import { DOCUMENT, TENANT, VALUES } from "@/test-utils/contractDocumentFixtures";
import { NavigationGuardProvider } from "@/components/NavigationGuard";

jest.mock("@/features/contract-documents/api", () => ({
  fetchContractDocument: jest.fn(), fetchContractDocumentDraft: jest.fn(), fetchContractDocumentFiles: jest.fn(),
  registerContractDocument: jest.fn(), rejectContractDocument: jest.fn(),
  fetchContractDocuments: jest.fn(),
}));
jest.mock("@/features/tenants/api", () => ({ fetchTenant: jest.fn(), updateTenant: jest.fn() }));
jest.mock("@/features/properties/api", () => ({ fetchUserProperties: jest.fn(), updateProperty: jest.fn() }));
const mockDocument = jest.mocked(fetchContractDocument);
const mockDraft = jest.mocked(fetchContractDocumentDraft);
const mockFiles = jest.mocked(fetchContractDocumentFiles);
const mockRegister = jest.mocked(registerContractDocument);
const mockReject = jest.mocked(rejectContractDocument);
const mockTenant = jest.mocked(fetchTenant);
const mockUpdateTenant = jest.mocked(updateTenant);
const mockProperties = jest.mocked(fetchUserProperties);
const mockUpdateProperty = jest.mocked(updateProperty);
const mockQueue = jest.mocked(fetchContractDocuments);
const PROPERTIES = [
  { propertyId: 2, name: "내 건물", address: "서울시 원래 주소", activeTenantCount: 1, createdAt: "2026-09-01", updatedAt: "2026-09-01" },
  // 주소가 없는 건물은 서버 응답에서 address가 생략된다.
  { propertyId: 3, name: "다른 건물", activeTenantCount: 0, createdAt: "2026-09-01", updatedAt: "2026-09-01" },
];
const onBack = jest.fn();
let client: QueryClient;
let rerenderPage: (page: ReactNode) => void;
// jsdom은 CSS motion 완료 이벤트를 발생시키지 않는다. 공개 테마 설정으로 모션만 끈다.
function adminPage(content?: ReactNode) {
  return <QueryClientProvider client={client}><ConfigProvider theme={{ token: { motion: false } }}><App><NavigationGuardProvider>{content}</NavigationGuardProvider></App></ConfigProvider></QueryClientProvider>;
}
function renderReview(cachedTenant?: typeof TENANT, continuation?: { returnPath: string; position: number; onNavigate: (path: string) => void }) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  if (cachedTenant) client.setQueryData(tenantKeys.detail(cachedTenant.tenantId), cachedTenant);
  const { rerender } = render(adminPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} continuation={continuation} />));
  rerenderPage = (page) => rerender(adminPage(page));
}
// 목록이나 다른 계약서로 이동해 검수 화면만 사라진 상태다. 알림을 띄우는 앱 영역은 그대로 남는다.
function leaveReview() {
  rerenderPage(null);
}
async function applyDraft() {
  fireEvent.click(await screen.findByRole("button", { name: "이전 검수 입력 불러오기" }));
  fireEvent.click(await screen.findByRole("button", { name: "불러오기" }));
  await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue("홍길동"));
}
async function openOriginal() {
  fireEvent.click(await screen.findByRole("button", { name: "계약서 원본 펼치기" }));
  return screen.findByRole("img", { name: "계약서 1페이지" });
}
async function selectProperty(name: string) {
  fireEvent.mouseDown(screen.getByLabelText("등록할 건물"));
  fireEvent.click(await screen.findByText(name));
}
async function openPropertyModal(kind: "edit" | "new") {
  if (kind === "new") {
    fireEvent.mouseDown(screen.getByLabelText("등록할 건물"));
    fireEvent.click(await screen.findByRole("button", { name: "새 건물 추가" }));
  } else fireEvent.click(screen.getByRole("button", { name: "정보 수정" }));
  return screen.findByRole("dialog");
}
async function applyProperty(name: string, address: string, kind: "edit" | "new" = "edit") {
  const dialog = await openPropertyModal(kind);
  if (kind === "edit") await waitFor(() => expect(within(dialog).getByLabelText("건물명")).not.toHaveValue(""));
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: name } });
  fireEvent.change(within(dialog).getByLabelText("주소 (선택)"), { target: { value: address } });
  fireEvent.click(within(dialog).getByRole("button", { name: kind === "new" ? "추가하고 선택" : "변경 내용 적용" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}
// 서버의 건물 정보가 바뀌고 화면이 그 값을 다시 받은 상태다. 쿼리 캐시는 다음 매크로태스크에 구독 화면으로 변경을
// 알리므로 이어지는 클릭이 새로 받은 서버 값을 보도록 그 알림까지 기다린다.
async function receiveProperties(properties: typeof PROPERTIES) {
  mockProperties.mockResolvedValue({ properties });
  await act(async () => {
    client.setQueryData(propertyKeys.user(DOCUMENT.userId), { properties });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
function problem(status: number, detail: string) {
  return new AxiosError("request failed", undefined, undefined, undefined, {
    data: { type: "/problems/request-failed", title: "Request Failed", detail, status },
    status, statusText: "Request Failed", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  });
}
function conflict(detail: string) {
  return new AxiosError("conflict", undefined, undefined, undefined, {
    data: { type: "/problems/contract-registration-not-allowed", title: "Conflict", detail, status: 409 },
    status: 409, statusText: "Conflict", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  });
}
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(useAdminViewport).mockReturnValue("compact");
  jest.spyOn(window, "confirm").mockReturnValue(false);
  mockDocument.mockResolvedValue(DOCUMENT);
  mockDraft.mockResolvedValue(null);
  mockFiles.mockResolvedValue({ files: [{ fileId: "file-1", fileIndex: 0, contentType: "image/jpeg", url: "https://example.test/contract.jpg", expiresAt: "2026-09-30T10:00:00Z" }] });
  mockTenant.mockResolvedValue(TENANT);
  mockProperties.mockResolvedValue({ properties: PROPERTIES });
  mockRegister.mockResolvedValue({ documentId: DOCUMENT.documentId, status: "REGISTERED", tenantId: 9, uploadStatus: "SUBMITTED" });
  mockReject.mockResolvedValue({ documentId: DOCUMENT.documentId, status: "REJECTED", uploadStatus: "SUBMITTED" });
});
afterEach(() => { client?.clear(); jest.restoreAllMocks(); });

test("보관 초안이 없어도 수동 검수 화면을 열고 원본 파일을 표시한다", async () => {
  renderReview();
  expect(await screen.findByLabelText("세입자 이름")).toBeEnabled();
  await waitFor(() => expect(mockDraft).toHaveBeenCalledWith(DOCUMENT.documentId));
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
  expect(screen.queryByText("이전 검수 입력")).not.toBeInTheDocument();
  expect(await openOriginal()).toHaveAttribute("src", "https://example.test/contract.jpg");
});

test("일시납 초안을 불러오면 총액과 필수 종료일을 보존해 새 계약으로 등록한다", async () => {
  const values = { ...VALUES, rentChargeFrequency: "ONE_TIME" as const, billingTiming: "PREPAID" as const,
    startDate: "2026-03-20", endDate: "2027-04-19", rentPrice: 18_000_001, depositAmount: 60_000_000 };
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values });
  renderReview();
  await applyDraft();
  expect(screen.getByRole("radio", { name: "계약기간 일시납" })).toBeChecked();
  expect(await screen.findByLabelText("계약기간 임대료 총액")).toHaveValue("1,800.0001");
  expect(screen.getByLabelText("보증금")).toHaveValue("6,000");
  fireEvent.click(screen.getByRole("button", { name: "보증금 만원 단위, 원으로 전환" }));
  expect(screen.getByLabelText("보증금")).toHaveValue("60,000,000");
  expect(screen.getByLabelText("계약 종료일")).toHaveValue("2027-04-19");
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, values));
  expect(mockRegister.mock.calls[0][1]).not.toHaveProperty("rentBillingCycle");
});

test("매월 초안도 종료일이 없으면 등록을 막고 입력 후에만 활성화한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: { ...VALUES, endDate: null } });
  renderReview();
  await applyDraft();
  const submit = screen.getByRole("button", { name: "계약 등록" });
  const end = screen.getByLabelText("계약 종료일");
  expect(end).toHaveAttribute("aria-required", "true");
  expect(submit).toBeDisabled();
  await waitFor(() => expect(submit).toHaveAccessibleDescription(/필요: 계약 종료일/));
  fireEvent.submit(end.closest("form")!);
  expect(await screen.findByText("계약 종료일을 선택해 주세요.")).toBeInTheDocument();
  expect(mockRegister).not.toHaveBeenCalled();
  fireEvent.change(end, { target: { value: "2027-08-31" } });
  fireEvent.blur(end);
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, VALUES));
});

test.each(["02-234-5678", "031-234-5678"])("지역번호 연락처 %s인 초안을 불러와 같은 번호로 계약을 등록한다", async (phone) => {
  const values = { ...VALUES, phone };
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values });
  renderReview();
  await applyDraft();
  expect(screen.getByLabelText("연락처")).toHaveValue(phone);
  const submit = screen.getByRole("button", { name: "계약 등록" });
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, values));
});

test("작성 중 목록 이동을 취소하면 입력을 보존하고 명시적으로 승인하면 이동한다", async () => {
  renderReview();
  const name = await screen.findByLabelText("세입자 이름");
  await act(async () => {
    fireEvent.change(name, { target: { value: "입력 중인 임차인" } });
  });
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
  expect(name).toHaveValue("입력 중인 임차인");
  jest.mocked(window.confirm).mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(onBack).toHaveBeenCalledTimes(1);
});

test("저장할 수 없는 납부일만 입력해도 목록 이동 전에 확인하고 등록 버튼을 열지 않는다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  const paymentDay = await screen.findByLabelText("납부일");
  await act(async () => { fireEvent.change(paymentDay, { target: { value: "1e1" } }); });
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
  expect(paymentDay).toHaveValue("1e1");

  await applyDraft();
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  await act(async () => { fireEvent.change(paymentDay, { target: { value: "35" } }); });
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
  expect(screen.getByText("필요: 납부일")).toBeInTheDocument();
});

test("건물 선택 변경과 적용한 초안도 이탈을 보호하며 되돌리면 보호를 해제한다", async () => {
  renderReview();
  await screen.findByLabelText("세입자 이름");
  await waitFor(() => expect(screen.getByLabelText("등록할 건물")).toBeEnabled());
  await selectProperty("다른 건물");
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
  await selectProperty("내 건물");
  await applyProperty("변경 예정 건물", "새 주소");
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(2);
  expect(onBack).toHaveBeenCalledTimes(1);
});

test("적용 전 새 건물 모달 입력도 새로고침을 보호하고 취소하면 초안을 폐기한다", async () => {
  renderReview();
  await screen.findByLabelText("세입자 이름");
  await waitFor(() => expect(screen.getByLabelText("등록할 건물")).toBeEnabled());
  const dialog = await openPropertyModal("new");
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "아직 적용하지 않은 건물" } });
  const dirty = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(dirty);
  expect(dirty.defaultPrevented).toBe(true);
  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const clean = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(clean);
  expect(clean.defaultPrevented).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).not.toHaveBeenCalled();
});

test.each(["계약 시작일", "계약 종료일"])("아직 날짜로 확정하지 않은 %s 직접 입력도 새로고침에서 보호한다", async (label) => {
  renderReview();
  const dateInput = await screen.findByLabelText(label);
  const clean = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(clean);
  expect(clean.defaultPrevented).toBe(false);
  fireEvent.focus(dateInput);
  fireEvent.input(dateInput, { target: { value: "20261" } });
  const dirty = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(dirty);
  expect(dirty.defaultPrevented).toBe(true);
});

test("미확정 종료일만 입력해도 목록 이동 취소 시 확정된 날짜를 유지하고 지우면 보호를 해제한다", async () => {
  renderReview();
  const endDate = await screen.findByLabelText("계약 종료일");
  expect(endDate.id).not.toBe("endDate");
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("");
  fireEvent.focus(endDate);
  fireEvent.input(endDate, { target: { value: "20261001" } });
  const dirty = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(dirty);
  expect(dirty.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
  await waitFor(() => expect(endDate).toHaveValue("2026-10-01"));
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("");
  fireEvent.click(within(endDate.closest(".ant-picker") as HTMLElement).getByRole("button"));
  await waitFor(() => {
    expect(endDate).toHaveValue("");
    const cleared = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(cleared);
    expect(cleared.defaultPrevented).toBe(false);
  });
});

test("미완성 종료일은 기존 blur 동작으로 되돌아간 뒤에는 미저장 입력으로 남지 않는다", async () => {
  renderReview();
  const endDate = await screen.findByLabelText("계약 종료일");
  fireEvent.focus(endDate);
  fireEvent.input(endDate, { target: { value: "2027" } });
  fireEvent.blur(endDate, { relatedTarget: screen.getByLabelText("세입자 이름") });
  await waitFor(() => expect(endDate).toHaveValue(""));
  const clean = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(clean);
  expect(clean.defaultPrevented).toBe(false);
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("");
});

test("등록 성공은 완료 패널로 전환하고 다음 큐 조회 실패를 저장 실패와 구분해 재조회한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  mockQueue.mockRejectedValueOnce(new Error("큐 조회 실패")).mockResolvedValueOnce({ documents: [], page: 1, size: 50, totalElements: 0 })
    .mockResolvedValueOnce({ documents: [], page: 0, size: 50, totalElements: 0 });
  const navigate = jest.fn();
  renderReview(undefined, { returnPath: "/contract-documents?page=2&size=50", position: 3, onNavigate: navigate });
  await applyDraft();
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await screen.findByRole("button", { name: "다음 계약서 검수" });
  expect(onBack).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("세입자 이름")).not.toBeInTheDocument();
  const saved = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(saved);
  expect(saved.defaultPrevented).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "다음 계약서 검수" }));
  await screen.findByText("처리는 완료되었습니다 · 다음 계약서 조회 실패");
  expect(screen.queryByText("저장 실패")).not.toBeInTheDocument();
  expect(mockRegister).toHaveBeenCalledTimes(1);
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "다음 계약서 다시 조회" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/contract-documents?page=1&size=50"));
  expect(mockRegister).toHaveBeenCalledTimes(1);
  expect(window.confirm).not.toHaveBeenCalled();
});

test("등록 뒤 상세가 먼저 등록 완료로 바뀌고 건물 재조회가 늦어도 완료 패널과 다음 검수를 유지한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview(undefined, { returnPath: "/contract-documents", position: 0, onNavigate: jest.fn() });
  await applyDraft();
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  mockProperties.mockReturnValue(new Promise<never>(() => undefined));
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  expect(await screen.findByRole("button", { name: "다음 계약서 검수" })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("heading", { name: "계약서 열람" })).toBeInTheDocument());
  expect(screen.getByRole("button", { name: "다음 계약서 검수" })).toBeInTheDocument();
  expect(screen.queryByText("저장 실패")).not.toBeInTheDocument();
});

test("기간 중복 승인 뒤 재등록 응답보다 상세 조회가 먼저 등록 완료를 받아도 완료 패널과 다음 검수를 유지한다", async () => {
  let releaseDetail!: () => void;
  let resolveRetry!: (result: Awaited<ReturnType<typeof registerContractDocument>>) => void;
  mockRegister.mockImplementationOnce(async () => {
    // 거절 뒤 시작한 상세 재조회는 승인한 재등록이 서버에서 처리된 다음에 끝나 등록 완료를 받는다.
    mockDocument.mockImplementationOnce(() => new Promise((resolve) => {
      releaseDetail = () => resolve({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
    }));
    throw overlapError();
  }).mockImplementationOnce(() => new Promise((resolve) => { resolveRetry = resolve; }));
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview(undefined, { returnPath: "/contract-documents", position: 0, onNavigate: jest.fn() });
  await applyDraft();
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  fireEvent.click(await screen.findByRole("button", { name: "겹쳐도 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledTimes(2));
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  await act(async () => { releaseDetail(); });
  await waitFor(() => expect(screen.getByRole("heading", { name: "계약서 열람" })).toBeInTheDocument());
  // 응답 전에 등록된 임차인 수정 화면을 열면 응답을 받아 완료 안내로 바뀔 때 그 사이 고친 내용이 사라진다.
  expect(await screen.findByText("등록 결과를 확인하는 중입니다.")).toBeInTheDocument();
  expect(screen.queryByText("등록된 임차인 수정")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("세입자 이름")).not.toBeInTheDocument();
  await act(async () => { resolveRetry({ documentId: DOCUMENT.documentId, status: "REGISTERED", tenantId: TENANT.tenantId, uploadStatus: "SUBMITTED" }); });
  expect(await screen.findAllByRole("button", { name: "다음 계약서 검수" })).toHaveLength(1);
  const toasts = [...document.querySelectorAll(".ant-notification-notice-title")].map((title) => title.textContent);
  expect(toasts.filter((title) => title === "임차인 등록이 완료되었습니다.")).toHaveLength(1);
  expect(screen.queryByText("등록 결과를 확인하는 중입니다.")).not.toBeInTheDocument();
  expect(screen.queryByText("저장 실패")).not.toBeInTheDocument();
});

test("등록 응답을 잃으면 저장 실패 대신 결과 확인을 안내하고 다시 조회한 상세로 등록 여부를 보여 준다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  mockRegister.mockRejectedValue(new AxiosError("Network Error", AxiosError.ERR_NETWORK));
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  expect(await screen.findByText("등록 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(screen.getByText("응답을 받지 못했습니다.")).toBeInTheDocument();
  expect(screen.getByText("이미 등록됐을 수 있으니 계약서 상태를 확인한 뒤 다시 시도해 주세요.")).toBeInTheDocument();
  expect(screen.queryByText("저장 실패")).not.toBeInTheDocument();
  expect(await screen.findByText("등록된 임차인 수정")).toBeInTheDocument();
  expect(mockRegister).toHaveBeenCalledTimes(1);
});

test("반려 성공 후에는 입력 보호를 해제하고 최신 큐의 다음 계약서로 이어간다", async () => {
  const next = { ...DOCUMENT, documentId: "document-next" };
  mockQueue.mockResolvedValue({ documents: [next], page: 0, size: 50, totalElements: 1 });
  const navigate = jest.fn();
  renderReview(undefined, { returnPath: "/contract-documents?size=50", position: 0, onNavigate: navigate });
  fireEvent.change(await screen.findByLabelText("세입자 이름"), { target: { value: "폐기할 초안" } });
  fireEvent.click(screen.getByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출"));
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  await screen.findByRole("button", { name: "다음 계약서 검수" });
  const saved = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(saved);
  expect(saved.defaultPrevented).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "다음 계약서 검수" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  const url = new URL(navigate.mock.calls[0][0], "https://admin.test");
  expect(url.pathname).toBe("/contract-documents/document-next");
  expect(url.searchParams.get("returnTo")).toBe("/contract-documents?size=50");
  expect(window.confirm).not.toHaveBeenCalled();
  expect(mockRegister).not.toHaveBeenCalled();
  expect(mockReject).toHaveBeenCalledTimes(1);
});

test("좁은 화면의 플로팅 원본 Drawer는 열기·새로고침·닫기 중 임차인 입력을 유지한다", async () => {
  renderReview();
  const source = await screen.findByRole("region", { name: "계약서 원본 영역" });
  const sourceView = within(source);
  const toggle = sourceView.getByRole("button", { name: "계약서 원본 펼치기" });
  const input = await screen.findByLabelText("세입자 이름");
  async function openSource() {
    expect(toggle).toHaveAccessibleName("계약서 원본 펼치기");
    fireEvent.click(toggle);
    const drawer = await screen.findByRole("dialog", { name: /계약서 원본/ });
    await within(drawer).findByRole("img", { name: "계약서 1페이지" });
    return drawer;
  }
  await waitFor(() => expect(toggle).toHaveAttribute("title", "1페이지"));
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(sourceView.queryByRole("img", { name: "계약서 1페이지" })).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: "입력 중인 이름" } });
  let drawer = await openSource();
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  const refresh = within(drawer).getByRole("button", { name: "원본 새로고침" });
  fireEvent.click(refresh);
  await waitFor(() => expect(mockFiles).toHaveBeenCalledTimes(2));
  const original = within(drawer).getByRole("img", { name: "계약서 1페이지" });
  fireEvent.mouseEnter(original);
  fireEvent.click(original);
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  fireEvent.keyDown(drawer, { key: "Escape", code: "Escape", keyCode: 27 });
  expect(toggle).toHaveAccessibleName("계약서 원본 펼치기");
  await waitFor(() => expect(toggle).toHaveFocus());
  expect(input).toHaveValue("입력 중인 이름");
  expect(sourceView.queryByRole("img", { name: "계약서 1페이지" })).not.toBeInTheDocument();
  const inputPane = screen.getByRole("region", { name: "계약서 입력 영역" });
  act(() => inputPane.focus());
  expect(inputPane).toHaveFocus();
  drawer = await openSource();
  expect(input).toHaveValue("입력 중인 이름");
  fireEvent.click(within(drawer).getByRole("button", { name: "계약서 원본 닫기" }));
  expect(toggle).toHaveAccessibleName("계약서 원본 펼치기");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("네트워크가 다시 연결돼도 원본을 다시 조회하지 않아 보던 이미지의 확대와 회전을 유지한다", async () => {
  renderReview();
  const image = await openOriginal();
  Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 1200 } });
  fireEvent.load(image);
  const region = screen.getByRole("region", { name: "계약서 1페이지 확대 원본" });
  fireEvent.keyDown(region, { key: "+" });
  fireEvent.click(screen.getByRole("button", { name: "계약서 1페이지 시계 방향으로 90도 회전" }));
  expect(region.firstElementChild).toHaveStyle({ width: "125%" });
  expect(screen.getByText("계약서 1페이지 회전 90도")).toBeInTheDocument();
  const calls = mockFiles.mock.calls.length;
  try {
    await act(async () => { onlineManager.setOnline(false); });
    await act(async () => { onlineManager.setOnline(true); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mockFiles).toHaveBeenCalledTimes(calls);
    expect(screen.getByRole("img", { name: "계약서 1페이지" })).toBe(image);
    expect(screen.getByRole("region", { name: "계약서 1페이지 확대 원본" }).firstElementChild).toHaveStyle({ width: "125%" });
    expect(screen.getByText("계약서 1페이지 회전 90도")).toBeInTheDocument();
  } finally {
    onlineManager.setOnline(true);
  }
});

test("원본을 접어도 조회 실패를 헤더에 표시하고 펼치면 다시 조회할 수 있다", async () => {
  mockFiles.mockRejectedValue(new Error("unavailable"));
  renderReview();
  const toggle = await screen.findByRole("button", { name: "계약서 원본 펼치기" });
  await waitFor(() => expect(toggle).toHaveAttribute("title", "원본 조회 실패"));
  fireEvent.click(toggle);
  expect(screen.getByText("원본을 불러오지 못했습니다.")).toBeInTheDocument();
  expect(screen.getByText("보관 기간이나 접근 권한을 확인해 주세요.")).toBeInTheDocument();
  mockFiles.mockResolvedValue({ files: [{ fileId: "file-1", fileIndex: 0, contentType: "image/jpeg", url: "https://example.test/contract.jpg", expiresAt: "2026-09-30T10:00:00Z" }] });
  fireEvent.click(screen.getByRole("button", { name: "원본 새로고침" }));
  expect(await screen.findByRole("img", { name: "계약서 1페이지" })).toBeInTheDocument();
});

test.each(["same", "new"])("원본 이미지 실패 후 %s URL을 다시 발급하면 이미지 상태를 복구하고 임차인 초안을 유지한다", async (kind) => {
  let now = Date.now();
  jest.spyOn(Date, "now").mockImplementation(() => now);
  renderReview();
  const input = await screen.findByLabelText("세입자 이름");
  fireEvent.change(input, { target: { value: "보존할 임차인 초안" } });
  const original = await openOriginal();
  fireEvent.error(original);
  expect(screen.getByText("계약서 1페이지를 표시할 수 없습니다.")).toBeVisible();
  expect(screen.getByText("브라우저에서 원본을 불러오지 못했습니다. 원본 새로고침으로 다시 시도해 주세요.")).toBeVisible();

  const url = kind === "same" ? "https://example.test/contract.jpg" : "https://example.test/refreshed-contract.jpg";
  let resolveRefresh!: (value: Awaited<ReturnType<typeof fetchContractDocumentFiles>>) => void;
  mockFiles.mockImplementationOnce(() => new Promise((resolve) => { resolveRefresh = resolve; }));
  const refresh = screen.getByRole("button", { name: "계약서 1페이지 원본 새로고침" });
  fireEvent.click(refresh);
  fireEvent.click(refresh);
  await waitFor(() => expect(refresh).toBeDisabled());
  expect(screen.getByRole("button", { name: "원본 새로고침" })).toBeDisabled();
  expect(mockFiles).toHaveBeenCalledTimes(2);
  expect(input).toHaveValue("보존할 임차인 초안");

  now += 1;
  await act(async () => { resolveRefresh({ files: [{ fileId: "file-1", fileIndex: 0, contentType: "image/jpeg", url, expiresAt: "2026-10-04T12:00:00Z" }] }); });
  const refreshed = await screen.findByRole("img", { name: "계약서 1페이지" });
  expect(refreshed).toHaveAttribute("src", url);
  expect(refreshed).not.toBe(original);
  expect(screen.queryByText("계약서 1페이지를 표시할 수 없습니다.")).not.toBeInTheDocument();
  expect(input).toHaveValue("보존할 임차인 초안");
  expect(screen.getByRole("button", { name: "원본 새로고침" })).toBeEnabled();
  fireEvent.load(refreshed);
  expect(screen.queryByText("계약서 1페이지를 표시할 수 없습니다.")).not.toBeInTheDocument();
});

test("해당 임대인의 건물을 선택해 등록하고 건물 목록과 초안 재조회에도 선택·임차인 입력을 유지한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  expect(mockProperties).toHaveBeenCalledWith(DOCUMENT.userId);
  await selectProperty("다른 건물");
  fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "수정 중인 이름" } });
  await act(async () => {
    client.setQueryData(propertyKeys.user(DOCUMENT.userId), { properties: [...PROPERTIES].reverse() });
    client.setQueryData(contractDocumentKeys.draft(DOCUMENT.documentId), { documentId: DOCUMENT.documentId, values: { ...VALUES, name: "새 초안 이름" } });
  });
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("수정 중인 이름");
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, { ...VALUES, name: "수정 중인 이름", propertyId: 3 }));
  expect(mockUpdateProperty).not.toHaveBeenCalled();
});

test("주소가 생략된 건물의 정보 수정 창을 바꾸지 않고 적용하면 건물 수정 없이 등록한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  await selectProperty("다른 건물");
  await applyProperty("다른 건물", "");
  expect(screen.queryByText("수정 예정")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, { ...VALUES, propertyId: 3 }));
  expect(mockRegister.mock.calls[0][1]).not.toHaveProperty("propertyUpdate");
});

test("앞뒤 공백이 있는 서버 건물 정보를 바꾸지 않고 적용하면 건물 수정 없이 등록한다", async () => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], name: " 내 건물 ", address: " 서울시 원래 주소 " }, PROPERTIES[1]] });
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  const dialog = await openPropertyModal("edit");
  await waitFor(() => expect(within(dialog).getByLabelText("건물명")).toHaveValue(" 내 건물 "));
  fireEvent.click(within(dialog).getByRole("button", { name: "변경 내용 적용" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.queryByText("수정 예정")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, VALUES));
  expect(mockRegister.mock.calls[0][1]).not.toHaveProperty("propertyUpdate");
});

test("건물 목록을 다시 받기 전에 연 정보 수정 창을 그대로 적용하면 새로 받은 주소를 지우지 않는다", async () => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  const dialog = await openPropertyModal("edit");
  await waitFor(() => expect(within(dialog).getByLabelText("건물명")).toHaveValue("내 건물"));
  await receiveProperties(PROPERTIES);
  fireEvent.click(within(dialog).getByRole("button", { name: "변경 내용 적용" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.queryByText("수정 예정")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, VALUES));
});

test("편집 중이나 적용 뒤에 서버 건물 정보가 바뀌면 이전 화면 값으로 덮어쓰지 않고 최신 정보로 다시 입력하게 한다", async () => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  const dialog = await openPropertyModal("edit");
  await waitFor(() => expect(within(dialog).getByLabelText("건물명")).toHaveValue("내 건물"));
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "랜디빌라" } });
  await receiveProperties(PROPERTIES);
  fireEvent.click(within(dialog).getByRole("button", { name: "변경 내용 적용" }));
  expect(await within(dialog).findByText("편집하는 동안 건물 정보가 바뀌었습니다.")).toBeInTheDocument();
  expect(screen.queryByText("수정 예정")).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "최신 정보로 다시 입력" }));
  await waitFor(() => expect(within(dialog).getByLabelText("주소 (선택)")).toHaveValue("서울시 원래 주소"));
  expect(within(dialog).getByLabelText("건물명")).toHaveValue("내 건물");
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "랜디빌라" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "변경 내용 적용" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByText("수정 예정")).toBeInTheDocument();
  await receiveProperties([{ ...PROPERTIES[0], address: "서울시 새 주소" }, PROPERTIES[1]]);
  expect(await screen.findByText("수정 예정인 건물 정보가 최신 정보와 다릅니다.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
  // 최신 정보와 달라진 수정 예정 내용은 버리고 최신 정보에서 다시 시작한다.
  const reopened = await openPropertyModal("edit");
  await waitFor(() => expect(within(reopened).getByLabelText("주소 (선택)")).toHaveValue("서울시 새 주소"));
  expect(within(reopened).getByLabelText("건물명")).toHaveValue("내 건물");
  fireEvent.change(within(reopened).getByLabelText("건물명"), { target: { value: "랜디빌라" } });
  fireEvent.click(within(reopened).getByRole("button", { name: "변경 내용 적용" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.queryByText("수정 예정인 건물 정보가 최신 정보와 다릅니다.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId,
    { ...VALUES, propertyId: 2, propertyUpdate: { name: "랜디빌라", address: "서울시 새 주소" } }));
});

test.each([
  ["다른 곳에서 바뀐 건물 정보", () => mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: "서울시 새 주소" }, PROPERTIES[1]] }),
    "건물 정보가 바뀌어 등록하지 않았습니다.", "정보 수정에서 최신 정보로 다시 입력하거나 되돌린 뒤 등록해 주세요.", "수정 예정인 건물 정보가 최신 정보와 다릅니다.", 1],
  ["건물 정보 조회 실패", () => mockProperties.mockRejectedValue(problem(500, "서버 내부에 오류가 발생했습니다")),
    "건물 정보를 확인하지 못해 등록하지 않았습니다.", "서버 내부에 오류가 발생했습니다", "건물 정보를 불러오지 못했습니다.", 1],
  // 탈퇴한 유저의 목록처럼 삭제된 건물이 같은 이름·주소와 보존 정보로 남아 있다. 그 목록의 건물은 모두 활성 임차인이 없다.
  // 함께 저장할 건물이 없어졌으므로 수정 예정으로 표시하지 않는다.
  ["삭제된 건물 정보", () => mockProperties.mockResolvedValue({ properties: [
    { ...PROPERTIES[0], address: undefined, activeTenantCount: 0, deletedAt: "2026-12-01T09:00:00", retainedTenantCount: 0 },
    { ...PROPERTIES[1], retainedTenantCount: 0 },
  ] }), "건물 정보가 바뀌어 등록하지 않았습니다.", "정보 수정에서 최신 정보로 다시 입력하거나 되돌린 뒤 등록해 주세요.", "등록할 건물을 선택하거나 새 건물을 추가해 주세요.", 0],
])("등록할 때 다시 읽은 %s는 화면에 남은 이전 값으로 건물을 고치지 않고 알린다", async (_label, changeServer, title, detail, fieldNotice, pendingTags) => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  await applyProperty("바뀐 이름", "");
  // 화면의 건물 목록은 아직 다시 받지 않았다.
  changeServer();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  const notice = (await screen.findByText(title)).closest(".ant-notification-notice") as HTMLElement;
  expect(within(notice).getByText(detail)).toBeInTheDocument();
  expect(await screen.findByText(fieldNotice)).toBeInTheDocument();
  expect(screen.queryAllByText("수정 예정")).toHaveLength(pendingTags);
  expect(mockRegister).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
});

test("건물 정보 수정은 초안으로 표시하고 되돌릴 수 있으며 등록할 때만 주소 비우기를 함께 전송한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  await applyProperty("  랜디빌라  ", "");
  expect(screen.getByText("수정 예정")).toBeInTheDocument();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(mockRegister).not.toHaveBeenCalled();
  await selectProperty("다른 건물");
  expect(screen.queryByText("수정 예정")).not.toBeInTheDocument();
  await selectProperty("랜디빌라");
  expect(screen.getByText("수정 예정")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
  expect(screen.queryByText("수정 예정")).not.toBeInTheDocument();
  const dialog = await openPropertyModal("edit");
  await waitFor(() => expect(within(dialog).getByLabelText("건물명")).toHaveValue("내 건물"));
  const buildingName = within(dialog).getByRole("textbox", { name: "건물명" });
  const nameLabel = within(dialog).getByText("건물명", { selector: "label" }) as HTMLLabelElement;
  expect(nameLabel.control).toBe(buildingName);
  expect(buildingName.id).not.toBe(screen.getByLabelText("세입자 이름").id);
  expect(within(dialog).getByLabelText("주소 (선택)")).toHaveValue("서울시 원래 주소");
  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await applyProperty("  랜디빌라  ", "");
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, { ...VALUES, propertyId: 2, propertyUpdate: { name: "랜디빌라", address: null } }));
});

test("새 건물 추가를 취소해도 건물을 만들지 않고 새 초안은 배타적인 등록 payload로만 저장한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  const dialog = await openPropertyModal("new");
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "취소한 건물" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.queryByText("추가 예정")).not.toBeInTheDocument();
  expect(mockRegister).not.toHaveBeenCalled();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  await applyProperty(" 새 건물 ", " 서울시 새 주소 ", "new");
  expect(screen.getByText("추가 예정")).toBeInTheDocument();
  expect(screen.getByLabelText("세입자 이름")).toHaveValue(VALUES.name);
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, { ...VALUES, newProperty: { name: "새 건물", address: "서울시 새 주소" } }));
  expect(mockRegister.mock.calls[0][1]).not.toHaveProperty("propertyId");
  expect(mockRegister.mock.calls[0][1]).not.toHaveProperty("propertyUpdate");
});

test("새 건물 초안을 되돌리면 원래 건물을 사용하고 건물 필드 없는 기존 등록 요청을 보낸다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  await applyProperty("추가하지 않을 건물", "", "new");
  fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
  expect(screen.queryByText("추가 예정")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, VALUES));
});

test("새 건물 초안이 있어도 반려는 건물을 생성하거나 수정하지 않는다", async () => {
  renderReview();
  await screen.findByRole("button", { name: "정보 수정" });
  await waitFor(() => expect(screen.getByRole("button", { name: "정보 수정" })).toBeEnabled());
  await applyProperty("반려할 건물", "", "new");
  fireEvent.click(screen.getByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출"));
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  await waitFor(() => expect(mockReject).toHaveBeenCalledWith(DOCUMENT.documentId, { reason: "DUPLICATE", notifyUser: false }));
  expect(mockRegister).not.toHaveBeenCalled();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
});

test("등록 실패 후에도 새 건물 초안과 임차인 입력을 보존하며 재시도 payload를 유지한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  mockRegister.mockRejectedValueOnce(conflict("다시 확인해 주세요."));
  renderReview();
  await applyDraft();
  await applyProperty("재시도할 건물", "", "new");
  fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "유지할 임차인" } });
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  expect(await screen.findByText("다시 확인해 주세요.")).toBeInTheDocument();
  expect(screen.getByText("추가 예정")).toBeInTheDocument();
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("유지할 임차인");
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledTimes(2));
  expect(mockRegister.mock.calls[0][1]).toEqual(mockRegister.mock.calls[1][1]);
  expect(mockRegister.mock.calls[1][1]).toMatchObject({ name: "유지할 임차인", newProperty: { name: "재시도할 건물", address: null } });
});

test("건물 조회 오류는 등록을 잠그고 재조회 후 원래 건물을 확인하며 반려는 계속 허용한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  mockProperties.mockRejectedValueOnce(new Error("unavailable"));
  renderReview();
  await applyDraft();
  expect(await screen.findByText("건물 정보를 불러오지 못했습니다.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "반려" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  expect(mockRegister).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "건물 다시 조회" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  expect(mockProperties).toHaveBeenCalledTimes(2);
});

test("문서의 건물이 소유 목록에 없으면 등록을 막고 목록에 있는 건물을 선택해야 등록한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  mockProperties.mockResolvedValue({ properties: [PROPERTIES[1]] });
  renderReview();
  await applyDraft();
  expect(await screen.findByText("등록할 건물을 선택하거나 새 건물을 추가해 주세요.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "정보 수정" })).toBeDisabled();
  await selectProperty("다른 건물");
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, { ...VALUES, propertyId: 3 }));
});

test("새 건물 초안은 목록 재조회 실패와 복구 중에도 유지하고 실패 중에는 등록을 잠근다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  await applyProperty("유지할 새 건물", "", "new");
  mockProperties.mockRejectedValue(new Error("unavailable"));
  await act(async () => { await client.refetchQueries({ queryKey: propertyKeys.user(DOCUMENT.userId) }); });
  expect(await screen.findByText("건물 정보를 불러오지 못했습니다.")).toBeInTheDocument();
  expect(screen.getByText("추가 예정")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled());
  mockProperties.mockResolvedValue({ properties: PROPERTIES });
  fireEvent.click(screen.getByRole("button", { name: "건물 다시 조회" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, { ...VALUES, newProperty: { name: "유지할 새 건물", address: null } }));
});

test("탈퇴한 유저의 목록에 남은 삭제된 건물은 등록할 건물로 고를 수 없다", async () => {
  mockProperties.mockResolvedValue({ properties: [
    { ...PROPERTIES[0], activeTenantCount: 0, retainedTenantCount: 1 },
    { ...PROPERTIES[1], deletedAt: "2026-12-01T09:00:00", retainedTenantCount: 2 },
  ] });
  renderReview();
  await waitFor(() => expect(screen.getByLabelText("등록할 건물")).toBeEnabled());
  fireEvent.mouseDown(screen.getByLabelText("등록할 건물"));
  await screen.findByRole("button", { name: "새 건물 추가" });
  expect(Array.from(document.querySelectorAll(".ant-select-item-option-content"), (option) => option.textContent)).toEqual([PROPERTIES[0].name]);
});

test("건물 드롭다운의 새 건물 추가는 Tab으로 접근하고 Escape로 닫아 선택 필드로 돌아온다", async () => {
  renderReview();
  await waitFor(() => expect(screen.getByRole("button", { name: "정보 수정" })).toBeEnabled());
  const select = screen.getByLabelText("등록할 건물");
  fireEvent.mouseDown(select);
  const add = await screen.findByRole("button", { name: "새 건물 추가" });
  expect(fireEvent.keyDown(select, { key: "Tab" })).toBe(false);
  expect(add).toHaveFocus();
  fireEvent.keyDown(add, { key: "Escape" });
  await waitFor(() => expect(select).toHaveAttribute("aria-expanded", "false"));
  expect(select).toHaveFocus();
  expect(mockRegister).not.toHaveBeenCalled();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
});

test("건물명·주소는 Unicode code point 기준 255자까지 허용하고 공백 이름과 초과 입력은 적용하지 않는다", async () => {
  renderReview();
  await waitFor(() => expect(screen.getByRole("button", { name: "정보 수정" })).toBeEnabled());
  const dialog = await openPropertyModal("new");
  const apply = within(dialog).getByRole("button", { name: "추가하고 선택" });
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "   " } });
  fireEvent.click(apply);
  expect(await within(dialog).findByText("건물명을 입력해 주세요.")).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "😀".repeat(256) } });
  fireEvent.change(within(dialog).getByLabelText("주소 (선택)"), { target: { value: "😀".repeat(256) } });
  fireEvent.click(apply);
  expect(await within(dialog).findByText("건물명 입력은 255자 이하로 입력해 주세요.")).toBeInTheDocument();
  expect(await within(dialog).findByText("주소 입력은 255자 이하로 입력해 주세요.")).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "😀".repeat(255) } });
  fireEvent.change(within(dialog).getByLabelText("주소 (선택)"), { target: { value: "😀".repeat(255) } });
  fireEvent.click(apply);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByText("추가 예정")).toBeInTheDocument();
  expect(mockRegister).not.toHaveBeenCalled();
});

test.each([false, true])("floating 액션바는 wide=%s에서도 필수 입력에 따라 등록을 잠그고 입력을 복구한 뒤에만 제출한다", async (isDesktop) => {
  const breakpoint = jest.spyOn(Grid, "useBreakpoint").mockReturnValue({ xl: isDesktop });
  try {
    mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
    renderReview();
    const registration = await screen.findByRole("button", { name: "계약 등록" });
    const rejection = screen.getByRole("button", { name: "반려" });
    expect(registration).toBeDisabled();
    fireEvent.click(registration);
    expect(mockRegister).not.toHaveBeenCalled();

    await applyDraft();
    await waitFor(() => expect(registration).toBeEnabled());
    fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "" } });
    await waitFor(() => expect(registration).toBeDisabled());
    expect(rejection).toBeEnabled();
    fireEvent.click(registration);
    expect(mockRegister).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "홍길동" } });
    await waitFor(() => expect(registration).toBeEnabled());
    fireEvent.click(registration);
    await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, VALUES));
    expect(onBack).toHaveBeenCalledTimes(1);
  } finally {
    breakpoint.mockRestore();
  }
});

test("초안 재조회는 수정 중인 값을 보존하고 확인 버튼으로만 초안을 적용한다", async () => {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "직접 수정한 이름" } });
  await act(async () => {
    client.setQueryData(contractDocumentKeys.draft(DOCUMENT.documentId), { documentId: DOCUMENT.documentId, values: { ...VALUES, name: "새 초안" } });
  });
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("직접 수정한 이름");
  fireEvent.click(screen.getByRole("button", { name: "이전 검수 입력 불러오기" }));
  fireEvent.click(await screen.findByRole("button", { name: "불러오기" }));
  await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue("새 초안"));
});

test.each([
  ["계약서", "계약서를 불러오지 못했습니다.", "계약서를 찾을 수 없습니다.", () => mockDocument.mockRejectedValue(problem(404, "계약서를 찾을 수 없습니다."))],
  ["원본", "원본을 불러오지 못했습니다.", "원본 열람 권한이 없습니다.", () => mockFiles.mockRejectedValue(problem(403, "원본 열람 권한이 없습니다."))],
  ["이전 검수 입력", "이전 검수 입력을 불러오지 못했습니다.", "초안을 열람할 권한이 없습니다.", () => mockDraft.mockRejectedValue(problem(403, "초안을 열람할 권한이 없습니다."))],
  ["건물", "건물 정보를 불러오지 못했습니다.", "유저를 찾을 수 없습니다.", () => mockProperties.mockRejectedValue(problem(404, "유저를 찾을 수 없습니다."))],
  ["등록된 임차인", "등록된 임차인 정보를 불러오지 못했습니다.", "임차인을 찾을 수 없습니다.", () => {
    mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
    mockTenant.mockRejectedValue(problem(404, "임차인을 찾을 수 없습니다."));
  }],
])("%s 조회가 서버 설명과 함께 실패하면 화면 제목 아래에 서버 설명을 보여 준다", async (label, title, detail, fail) => {
  fail();
  renderReview();
  if (label === "원본") fireEvent.click(await screen.findByRole("button", { name: "계약서 원본 펼치기" }));
  const alert = (await screen.findByText(title)).closest<HTMLElement>(".ant-alert")!;
  expect(within(alert).getByText(detail)).toBeInTheDocument();
});

test("초안 로딩 실패는 경고하고 수동 입력을 막지 않는다", async () => {
  mockDraft.mockRejectedValue(new Error("storage unavailable"));
  renderReview();
  expect(await screen.findByText("이전 검수 입력을 불러오지 못했습니다.")).toBeInTheDocument();
  expect(screen.getByText("원본을 확인해 직접 입력할 수 있습니다.")).toBeInTheDocument();
  expect(screen.getByLabelText("세입자 이름")).toBeEnabled();
  expect(screen.getByRole("button", { name: "이전 입력 다시 조회" })).toBeInTheDocument();
});

test("반려 사유 선택 항목을 드롭다운 첫 번째에 표시하고 미선택 상태의 확정을 막는다", async () => {
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  const confirm = within(dialog).getByRole("button", { name: "반려 확정" });
  expect(within(dialog).getByText("반려 사유 선택")).toBeInTheDocument();
  expect(confirm).toBeDisabled();
  expect(within(dialog).getByLabelText("푸시 메시지")).toHaveValue("");
  expect(within(dialog).getByLabelText("푸시 메시지")).toBeDisabled();

  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  const emptyOption = await screen.findByText("반려 사유 선택", { selector: ".ant-select-item-option-content" });
  expect(Array.from(document.querySelectorAll(".ant-select-item-option-content"), (option) => option.textContent)).toEqual([
    "반려 사유 선택", "내용을 읽을 수 없음", "계약서가 아님", "만료된 계약서", "중복 제출",
  ]);
  fireEvent.click(emptyOption);
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(mockReject).not.toHaveBeenCalled();
});

test("반려 사유 미선택 시 알림 설정을 잠그고 알림이 기본 OFF인 사유도 선택하면 영역 잠금을 푼다", async () => {
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  const settings = within(dialog).getByRole("group", { name: "반려 결과 알림 설정" });
  const notificationSwitch = within(settings).getByRole("switch", { name: "사용자에게 결과 알림 보내기" });
  expect(settings).toHaveAttribute("aria-disabled", "true");
  expect(settings).toHaveAccessibleDescription("반려 사유를 먼저 선택해 주세요.");
  expect(within(dialog).getByText("반려 사유를 먼저 선택해 주세요.")).toBeInTheDocument();
  expect(notificationSwitch).toBeDisabled();

  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출", { selector: ".ant-select-item-option-content" }));
  expect(settings).toHaveAttribute("aria-disabled", "false");
  expect(within(dialog).queryByText("반려 사유를 먼저 선택해 주세요.")).not.toBeInTheDocument();
  expect(notificationSwitch).toBeEnabled();
  expect(notificationSwitch).toHaveAttribute("aria-checked", "false");
  expect(within(settings).getByLabelText("푸시 메시지")).toBeDisabled();

  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("반려 사유 선택", { selector: ".ant-select-item-option-content" }));
  expect(settings).toHaveAttribute("aria-disabled", "true");
  expect(within(dialog).getByText("반려 사유를 먼저 선택해 주세요.")).toBeInTheDocument();
  expect(notificationSwitch).toBeDisabled();
  expect(within(dialog).getByRole("button", { name: "반려 확정" })).toBeDisabled();
});

test("반려 사유를 선택한 뒤 첫 항목으로 돌아오면 확정과 알림 설정을 다시 비활성화한다", async () => {
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  const confirm = within(dialog).getByRole("button", { name: "반려 확정" });
  const notificationSwitch = within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" });
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출", { selector: ".ant-select-item-option-content" }));
  expect(confirm).toBeEnabled();
  fireEvent.click(notificationSwitch);
  expect(within(dialog).getByText("직접 변경")).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("푸시 메시지"), { target: { value: "미선택으로 돌아가면 초기화할 문구" } });

  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("반려 사유 선택", { selector: ".ant-select-item-option-content" }));
  expect(confirm).toBeDisabled();
  expect(notificationSwitch).toBeDisabled();
  expect(within(dialog).getByLabelText("푸시 메시지")).toBeDisabled();
  expect(within(dialog).getByLabelText("푸시 메시지")).toHaveValue("");
  expect(within(dialog).queryByText("직접 변경")).not.toBeInTheDocument();
  fireEvent.click(confirm);
  expect(mockReject).not.toHaveBeenCalled();

  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("내용을 읽을 수 없음", { selector: ".ant-select-item-option-content" }));
  expect(confirm).toBeEnabled();
  expect(notificationSwitch).toHaveAttribute("aria-checked", "true");
  expect(within(dialog).getByText("사유 기본값")).toBeInTheDocument();
});

test("반려 사유 네 가지의 알림·문구 기본값을 표시·전송하고 실패 후 다음 사유를 확인한다", async () => {
  for (let index = 0; index < 3; index++) mockReject.mockRejectedValueOnce(conflict("사유를 다시 확인해 주세요."));
  renderReview();
  const rejectButton = await screen.findByRole("button", { name: "반려" });
  expect(rejectButton).toBeEnabled();
  expect(screen.queryByLabelText("반려 사유")).not.toBeInTheDocument();
  fireEvent.click(rejectButton);
  const dialog = await screen.findByRole("dialog");
  const notificationSwitch = within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" });
  const confirm = within(dialog).getByRole("button", { name: "반려 확정" });
  expect(notificationSwitch).toBeDisabled();
  fireEvent.click(notificationSwitch);
  expect(confirm).toBeDisabled();
  expect(mockReject).not.toHaveBeenCalled();

  const reasons = [
    ["UNREADABLE", "내용을 읽을 수 없음", true, "계약서를 인식할 수 없었어요. 선명한 사진으로 다시 등록해 주세요."],
    ["NOT_A_CONTRACT", "계약서가 아님", true, "제출하신 문서가 계약서가 아니에요. 계약서를 촬영해 다시 등록해 주세요."],
    ["EXPIRED", "만료된 계약서", true, "계약 기간이 만료된 계약서예요. 현재 유효한 계약서를 다시 등록해 주세요."],
    ["DUPLICATE", "중복 제출", false, ""],
  ] as const;
  for (const [index, [reason, label, notifyUser, notificationMessage]] of reasons.entries()) {
    fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
    fireEvent.click(await screen.findByText(label));
    expect(notificationSwitch).toBeEnabled();
    expect(notificationSwitch).toHaveAttribute("aria-checked", String(notifyUser));
    expect(within(dialog).getByText("사유 기본값")).toBeInTheDocument();
    const message = within(dialog).getByLabelText("푸시 메시지");
    expect(message).toBeInTheDocument();
    expect(message).toHaveValue(notificationMessage);
    if (notifyUser) expect(message).toBeEnabled();
    else expect(message).toBeDisabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(mockReject).toHaveBeenNthCalledWith(index + 1, DOCUMENT.documentId, {
      reason, notifyUser, ...(notifyUser ? { notificationMessage } : {}),
    }));
    if (index < reasons.length - 1) {
      expect(await within(dialog).findByText("사유를 다시 확인해 주세요.")).toBeInTheDocument();
      await waitFor(() => expect(confirm).toBeEnabled());
      expect(onBack).not.toHaveBeenCalled();
    }
  }
  await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
  expect(mockRegister).not.toHaveBeenCalled();
});

test.each([
  ["DUPLICATE", "중복 제출", true],
  ["UNREADABLE", "내용을 읽을 수 없음", false],
] as const)("%s 사유(%s)의 기본값을 직접 바꿔 notifyUser=%s로 반려할 수 있다", async (reason, label, notifyUser) => {
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText(label));
  const notificationSwitch = within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" });
  fireEvent.click(notificationSwitch);
  expect(notificationSwitch).toHaveAttribute("aria-checked", String(notifyUser));
  expect(within(dialog).getByText("직접 변경")).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  await waitFor(() => expect(mockReject).toHaveBeenCalledWith(DOCUMENT.documentId, { reason, notifyUser }));
});

test("재렌더는 직접 선택을 유지하고 사유를 변경하면 새 사유의 기본값과 상태를 적용한다", async () => {
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  const notificationSwitch = within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" });
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출"));
  fireEvent.click(notificationSwitch);
  const message = within(dialog).getByLabelText("푸시 메시지");
  fireEvent.change(message, { target: { value: "직접 작성한 알림 문구" } });
  await act(async () => {
    client.setQueryData(contractDocumentKeys.draft(DOCUMENT.documentId), { documentId: DOCUMENT.documentId, values: VALUES });
  });
  expect(notificationSwitch).toHaveAttribute("aria-checked", "true");
  expect(within(dialog).getByText("직접 변경")).toBeInTheDocument();
  expect(message).toHaveValue("직접 작성한 알림 문구");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("만료된 계약서"));
  expect(notificationSwitch).toHaveAttribute("aria-checked", "true");
  expect(within(dialog).getByText("사유 기본값")).toBeInTheDocument();
  expect(within(dialog).queryByText("직접 변경")).not.toBeInTheDocument();
  expect(message).toHaveValue("계약 기간이 만료된 계약서예요. 현재 유효한 계약서를 다시 등록해 주세요.");
  fireEvent.click(notificationSwitch);
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("내용을 읽을 수 없음"));
  expect(notificationSwitch).toHaveAttribute("aria-checked", "true");
  expect(within(dialog).getByText("사유 기본값")).toBeInTheDocument();
  expect(message).toHaveValue("계약서를 인식할 수 없었어요. 선명한 사진으로 다시 등록해 주세요.");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출"));
  expect(notificationSwitch).toHaveAttribute("aria-checked", "false");
  expect(within(dialog).getByText("사유 기본값")).toBeInTheDocument();
  expect(message).toHaveValue("");
  expect(message).toBeDisabled();
});

test("기본 알림이 꺼진 중복 제출은 빈 메시지를 표시하고 알림을 켜 직접 작성한 문구를 전송한다", async () => {
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출"));
  const message = within(dialog).getByLabelText("푸시 메시지");
  expect(message).toBeInTheDocument();
  expect(within(dialog).getByText("푸시 메시지", { selector: "label" })).toBeInTheDocument();
  expect(message).toHaveValue("");
  expect(message).toBeDisabled();
  fireEvent.click(within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" }));
  expect(message).toBeEnabled();
  expect(message).toHaveValue("");
  fireEvent.change(message, { target: { value: "  이미 등록된 계약서라 추가 등록 없이 처리했어요.  " } });
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  await waitFor(() => expect(mockReject).toHaveBeenCalledWith(DOCUMENT.documentId, {
    reason: "DUPLICATE", notifyUser: true, notificationMessage: "이미 등록된 계약서라 추가 등록 없이 처리했어요.",
  }));
});

test("반려 모달을 취소하면 요청하지 않고 다시 열 때 사유와 알림 여부를 초기화한다", async () => {
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출"));
  fireEvent.click(within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" }));
  fireEvent.change(within(dialog).getByLabelText("푸시 메시지"), { target: { value: "다시 촬영해 주세요." } });
  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mockReject).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "반려" }));
  const reopenedDialog = await screen.findByRole("dialog");
  expect(within(reopenedDialog).getByRole("button", { name: "반려 확정" })).toBeDisabled();
  expect(within(reopenedDialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" })).toBeDisabled();
  expect(within(reopenedDialog).queryByText("직접 변경")).not.toBeInTheDocument();
  expect(within(reopenedDialog).getByLabelText("푸시 메시지")).toHaveValue("");
});

test("직접 작성한 반려 문구는 공백을 정리해 전송하고 실패·알림 토글 후에도 유지한다", async () => {
  mockReject.mockRejectedValueOnce(conflict("다시 시도해 주세요."))
    .mockResolvedValue({ documentId: DOCUMENT.documentId, status: "REJECTED", uploadStatus: "COMPLETED" });
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("내용을 읽을 수 없음"));
  const message = within(dialog).getByLabelText("푸시 메시지");
  expect(message).toHaveValue("계약서를 인식할 수 없었어요. 선명한 사진으로 다시 등록해 주세요.");
  expect(message).toHaveAttribute("maxlength", "255");
  fireEvent.change(message, { target: { value: "  계약서 전체가 보이도록 다시 촬영해 주세요.  " } });
  const toggle = within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" });
  fireEvent.click(toggle);
  expect(within(dialog).getByLabelText("푸시 메시지")).toBeInTheDocument();
  expect(within(dialog).getByLabelText("푸시 메시지")).toBeDisabled();
  fireEvent.click(toggle);
  expect(within(dialog).getByLabelText("푸시 메시지")).toHaveValue("  계약서 전체가 보이도록 다시 촬영해 주세요.  ");
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  expect(await within(dialog).findByText("다시 시도해 주세요.")).toBeInTheDocument();
  const request = { reason: "UNREADABLE", notifyUser: true, notificationMessage: "계약서 전체가 보이도록 다시 촬영해 주세요." };
  expect(mockReject).toHaveBeenLastCalledWith(DOCUMENT.documentId, request);
  expect(within(dialog).getByLabelText("푸시 메시지")).toHaveValue("  계약서 전체가 보이도록 다시 촬영해 주세요.  ");
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  await waitFor(() => expect(mockReject).toHaveBeenCalledTimes(2));
  expect(mockReject).toHaveBeenLastCalledWith(DOCUMENT.documentId, request);
  await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
});

test.each([false, true])("알림 여부=%s일 때 끈 알림과 공백 문구는 커스텀 본문을 전송하지 않는다", async (notifyUser) => {
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("내용을 읽을 수 없음"));
  fireEvent.change(within(dialog).getByLabelText("푸시 메시지"), { target: { value: notifyUser ? "   " : "전송하지 않을 문구" } });
  if (!notifyUser) fireEvent.click(within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  await waitFor(() => expect(mockReject).toHaveBeenCalledWith(DOCUMENT.documentId, { reason: "UNREADABLE", notifyUser }));
});

test("반려 실패는 모달과 선택한 사유 및 알림 여부를 유지해 재시도할 수 있다", async () => {
  mockReject.mockRejectedValueOnce(conflict("문서 상태가 바뀌었습니다."))
    .mockResolvedValue({ documentId: DOCUMENT.documentId, status: "REJECTED", uploadStatus: "COMPLETED" });
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("계약서가 아님"));
  fireEvent.click(within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  expect(await within(dialog).findByText("문서 상태가 바뀌었습니다.")).toBeInTheDocument();
  expect(onBack).not.toHaveBeenCalled();
  expect(within(dialog).getByRole("button", { name: "반려 확정" })).toBeEnabled();
  expect(within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" })).toHaveAttribute("aria-checked", "false");
  expect(within(dialog).getByText("직접 변경")).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  await waitFor(() => expect(mockReject).toHaveBeenCalledTimes(2));
  expect(mockReject).toHaveBeenLastCalledWith(DOCUMENT.documentId, { reason: "NOT_A_CONTRACT", notifyUser: false });
  expect(onBack).toHaveBeenCalledTimes(1);
});

test("반려 응답을 잃으면 반려 실패 대신 이미 반려됐을 수 있다고 알리고 문서 상태부터 확인하게 한다", async () => {
  mockReject.mockRejectedValueOnce(new AxiosError("Network Error", AxiosError.ERR_NETWORK));
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("계약서가 아님"));
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  const warning = (await within(dialog).findByText("반려 결과를 확인하지 못했습니다.")).closest(".ant-alert");
  expect(warning).toHaveClass("ant-alert-warning");
  expect(within(dialog).getByText("응답을 받지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByText("이미 반려됐을 수 있으니 계약서 상태를 확인한 뒤 다시 시도해 주세요.")).toBeInTheDocument();
  expect(within(dialog).queryByText("반려 실패")).not.toBeInTheDocument();
  expect(onBack).not.toHaveBeenCalled();
  expect(mockReject).toHaveBeenCalledTimes(1);

  // 다시 보낸 반려를 서버가 거절하면 이전 경고를 지우고 실패로 알린다.
  mockReject.mockRejectedValueOnce(conflict("문서 상태가 바뀌었습니다."));
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
  expect((await within(dialog).findByText("반려 실패")).closest(".ant-alert")).toHaveClass("ant-alert-error");
  expect(within(dialog).queryByText("반려 결과를 확인하지 못했습니다.")).not.toBeInTheDocument();
  expect(mockReject).toHaveBeenCalledTimes(2);
});

test("반려 요청 중에는 취소와 다른 결정 및 중복 요청을 막는다", async () => {
  let finishRejection!: (value: Awaited<ReturnType<typeof rejectContractDocument>>) => void;
  mockReject.mockReturnValue(new Promise((resolve) => { finishRejection = resolve; }));
  renderReview();
  fireEvent.click(await screen.findByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출"));
  const confirm = within(dialog).getByRole("button", { name: "반려 확정" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(mockReject).toHaveBeenCalledTimes(1));
  expect(within(dialog).getByRole("button", { name: "취소" })).toBeDisabled();
  expect(within(dialog).getByRole("switch", { name: "사용자에게 결과 알림 보내기" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "반려" })).toBeDisabled();
  expect(screen.getByLabelText("등록할 건물")).toBeDisabled();
  expect(screen.getByRole("button", { name: "정보 수정" })).toBeDisabled();
  await act(async () => { finishRejection({ documentId: DOCUMENT.documentId, status: "REJECTED", uploadStatus: "COMPLETED" }); });
  await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
});

test("등록된 임차인 수정도 원본 버튼에 액션 높이를 예약하고 입력 중 고정을 해제한다", async () => {
  jest.spyOn(Grid, "useBreakpoint").mockReturnValue({ xl: false });
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  renderReview();
  const name = await screen.findByLabelText("세입자 이름");
  const update = screen.getByRole("button", { name: "수정" });
  const actions = update.parentElement!;
  jest.spyOn(actions, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 700, 390, 80));
  fireEvent.scroll(window);
  await waitFor(() => expect(screen.getByRole("region", { name: "계약서 원본 영역" }).style.bottom).toContain("92px"));
  act(() => name.focus());
  expect(actions).toHaveStyle({ position: "static" });
});

test("등록된 임차인 refetch는 편집값을 덮지 않고 수정 요청에서 납부 방식을 제외한다", async () => {
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  mockUpdateTenant.mockResolvedValue(undefined);
  renderReview();
  await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue("홍길동"));
  expect(screen.getByLabelText("납부 방식")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "유지할 편집값" } });
  await act(async () => { client.setQueryData(tenantKeys.detail(TENANT.tenantId), { ...TENANT, name: "서버 새 이름" }); });
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("유지할 편집값");
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
  mockTenant.mockResolvedValue({ ...TENANT, name: "유지할 편집값" });
  await waitFor(() => expect(screen.getByRole("button", { name: "수정" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "수정" }));
  await waitFor(() => expect(mockUpdateTenant).toHaveBeenCalledTimes(1));
  expect(mockUpdateTenant.mock.calls[0][1]).toMatchObject({ name: "유지할 편집값", paymentDay: 25 });
  expect(mockUpdateTenant.mock.calls[0][1]).not.toHaveProperty("billingTiming");
  expect(mockUpdateTenant.mock.calls[0][1]).not.toHaveProperty("rentChargeFrequency");
  expect(mockDraft).not.toHaveBeenCalled();
  await screen.findByText("임차인 정보가 수정되었습니다.");
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(onBack).toHaveBeenCalledTimes(1);
});

test("반려 문서는 읽기 전용이며 등록과 초안 조회를 제공하지 않는다", async () => {
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REJECTED" });
  renderReview();
  expect(await screen.findByText("반려된 계약서입니다.")).toBeInTheDocument();
  expect(await openOriginal()).toHaveAttribute("src", "https://example.test/contract.jpg");
  expect(mockFiles).toHaveBeenCalledWith(DOCUMENT.documentId);
  expect(screen.queryByRole("button", { name: "계약 등록" })).not.toBeInTheDocument();
  expect(mockDraft).not.toHaveBeenCalled();
});

test("등록 완료 응답에서 임차인 ID가 생략되어도 빈 ID로 조회하지 않는다", async () => {
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: undefined });
  renderReview();
  expect(await screen.findByText("연결된 임차인 정보가 없습니다.")).toBeInTheDocument();
  expect(mockTenant).not.toHaveBeenCalled();
});

test("최초 진입 시 낡은 임차인 캐시 대신 이번 조회 결과로 폼을 초기화한다", async () => {
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  mockTenant.mockResolvedValue({ ...TENANT, rentPrice: 900000, name: "최신 이름" });
  renderReview(TENANT);
  await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue("최신 이름"));
  expect(screen.getByLabelText("월 임대료")).toHaveValue("90");
});

test("등록된 매월 계약의 종료일을 지우면 수정을 막고 다시 입력한 날짜로 저장한다", async () => {
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  mockTenant.mockResolvedValue({ ...TENANT, endDate: "2027-08-31" });
  mockUpdateTenant.mockResolvedValue(undefined);
  renderReview();
  await waitFor(() => expect(screen.getByLabelText("계약 종료일")).toHaveValue("2027-08-31"));
  const endDatePicker = screen.getByLabelText("계약 종료일").closest(".ant-picker")!;
  fireEvent.click(endDatePicker.querySelector(".ant-picker-clear")!);
  fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "수정" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "수정" })).toBeDisabled());
  const end = screen.getByLabelText("계약 종료일");
  fireEvent.submit(end.closest("form")!);
  expect(await screen.findByText("계약 종료일을 선택해 주세요.")).toBeInTheDocument();
  expect(mockUpdateTenant).not.toHaveBeenCalled();
  fireEvent.change(end, { target: { value: "2028-08-31" } });
  fireEvent.blur(end);
  await waitFor(() => expect(screen.getByRole("button", { name: "수정" })).toBeEnabled());
  mockTenant.mockResolvedValue({ ...TENANT, name: "수정", endDate: "2028-08-31" });
  fireEvent.click(screen.getByRole("button", { name: "수정" }));
  await waitFor(() => expect(mockUpdateTenant).toHaveBeenCalledTimes(1));
  expect(mockUpdateTenant.mock.calls[0][1].endDate).toBe("2028-08-31");
  expect(await screen.findByText("임차인 정보가 수정되었습니다.")).toBeInTheDocument();
  expect(screen.getByLabelText("계약 종료일")).toHaveValue("2028-08-31");
});

test("저장 후 조회 실패는 저장 실패와 구분하고 PATCH 재요청 없이 조회로 복구한다", async () => {
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  mockTenant.mockResolvedValueOnce(TENANT).mockRejectedValue(new Error("lookup failed"));
  mockUpdateTenant.mockResolvedValue(undefined);
  renderReview();
  await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue("홍길동"));
  fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "저장된 이름" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "수정" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "수정" }));
  expect(await screen.findByText("저장 완료 · 저장된 정보 조회 실패")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "수정" })).toBeDisabled();
  expect(screen.queryByText("저장 실패")).not.toBeInTheDocument();
  mockTenant.mockResolvedValue({ ...TENANT, name: "저장된 이름" });
  fireEvent.click(screen.getByRole("button", { name: "저장된 정보 다시 조회" }));
  await waitFor(() => expect(screen.queryByText("저장 완료 · 저장된 정보 조회 실패")).not.toBeInTheDocument());
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("저장된 이름");
  expect(mockUpdateTenant).toHaveBeenCalledTimes(1);
});

function overlapError(status = 409, type = "/problems/tenant-room-number-duplicated") {
  return new AxiosError("contract overlap", undefined, undefined, undefined, {
    data: { type, title: "계약 기간 중복", detail: "기존 계약과 기간이 겹칩니다.", status },
    status, statusText: "Conflict", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  });
}

async function prepareRegistration() {
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  await waitFor(() => expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled());
}
// 운영 기본값처럼 받은 데이터를 60초 동안 새 데이터로 본다. 상세는 검수 화면에 들어올 때마다 다시 받고, 초안·건물 목록 같은
// 다른 조회는 그 안에 다시 열어도 다시 조회하지 않는다.
function applyOperationalStaleTime() {
  client.setDefaultOptions({ queries: { retry: false, staleTime: 60_000 }, mutations: { retry: false } });
}
async function submitDecision(action: "등록" | "반려") {
  if (action === "등록") {
    fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
    return;
  }
  fireEvent.click(screen.getByRole("button", { name: "반려" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.mouseDown(within(dialog).getByLabelText("반려 사유"));
  fireEvent.click(await screen.findByText("중복 제출"));
  fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
}
// 다음 등록·반려 응답을 붙잡아 둔다. 응답을 잃어도 서버는 처리를 마쳤다.
function holdDecision(action: "등록" | "반려", outcome: "success" | "lost") {
  const held: { settle?: () => void } = {};
  const lost = () => new AxiosError("Network Error", AxiosError.ERR_NETWORK);
  if (action === "등록") {
    mockRegister.mockImplementationOnce(() => new Promise((resolve, reject) => {
      held.settle = () => outcome === "lost" ? reject(lost())
        : resolve({ documentId: DOCUMENT.documentId, status: "REGISTERED", tenantId: TENANT.tenantId, uploadStatus: "SUBMITTED" });
    }));
  } else {
    mockReject.mockImplementationOnce(() => new Promise((resolve, reject) => {
      held.settle = () => outcome === "lost" ? reject(lost())
        : resolve({ documentId: DOCUMENT.documentId, status: "REJECTED", uploadStatus: "SUBMITTED" });
    }));
  }
  return held;
}
// 실제 화면은 요청·쿼리 상태 알림을 매크로태스크마다 따로 그린다. act는 그 알림들을 한 번에 그려 사이의 화면을 놓치므로
// 이 구간만 act 밖에서 진행한다. 앞서 예약된 렌더가 남아 있으면 알림보다 먼저 최신 상태를 한꺼번에 그리므로 먼저 마친다.
async function renderOutsideAct(step: () => void) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    step();
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}
const DECIDED = {
  등록: { ...DOCUMENT, status: "REGISTERED" as const, tenantId: TENANT.tenantId },
  반려: { ...DOCUMENT, status: "REJECTED" as const },
};
async function expectDecidedView(action: "등록" | "반려") {
  if (action === "등록") await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue(TENANT.name));
  else expect(await screen.findByText("반려된 계약서입니다.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "계약 등록" })).not.toBeInTheDocument();
}

test("계약 기간 중복 시 입력과 건물 초안을 잠그고 승인한 동일 요청만 한 번 재시도한다", async () => {
  mockRegister.mockRejectedValueOnce(overlapError());
  await prepareRegistration();
  await applyProperty("확인할 건물", "확인할 주소");
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  const dialog = (await screen.findByRole("button", { name: "겹쳐도 등록" })).closest('[role="dialog"]') as HTMLElement;
  expect(mockRegister).toHaveBeenCalledTimes(1);
  const request = mockRegister.mock.calls[0][1];
  expect(request).toEqual({ ...VALUES, propertyId: DOCUMENT.propertyId, propertyUpdate: { name: "확인할 건물", address: "확인할 주소" } });
  expect(request).not.toHaveProperty("allowContractOverlap");
  expect(screen.getByLabelText("세입자 이름")).toBeDisabled();
  expect(screen.getByLabelText("등록할 건물")).toBeDisabled();
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "반려" })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole("button", { name: "겹쳐도 등록" }));
  await waitFor(() => expect(mockRegister).toHaveBeenCalledTimes(2));
  expect(mockRegister.mock.calls[1]).toEqual([DOCUMENT.documentId, { ...request, allowContractOverlap: true }]);
  await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
});

test("등록 직전에 진행 중이던 건물 목록 조회는 그 뒤의 수정을 놓칠 수 있어 새로 읽어 확인한다", async () => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  await applyDraft();
  await applyProperty("바뀐 이름", "");
  // 화면이 목록을 다시 조회하는 중에 다른 곳에서 주소를 입력했고, 그 조회는 수정 전 값을 돌려준다.
  let resolveStale!: () => void;
  mockProperties.mockImplementationOnce(() => new Promise((resolve) => {
    resolveStale = () => resolve({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  }));
  await act(async () => { void client.invalidateQueries({ queryKey: propertyKeys.user(DOCUMENT.userId) }); });
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: "서울시 새 주소" }, PROPERTIES[1]] });
  const callsBeforeRegister = mockProperties.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  // 진행 중이던 조회에 합류하지 않고 등록을 누른 뒤에 새로 읽는다. 늦게 도착한 이전 응답은 확인에 쓰지 않는다.
  await waitFor(() => expect(mockProperties).toHaveBeenCalledTimes(callsBeforeRegister + 1));
  await act(async () => { resolveStale(); });
  expect(await screen.findByText("건물 정보가 바뀌어 등록하지 않았습니다.")).toBeInTheDocument();
  expect(mockRegister).not.toHaveBeenCalled();
  // 확인 전에 시작한 조회가 늦게 끝나도 확인한 최신 목록을 이전 값으로 되돌리지 않는다.
  expect(client.getQueryData(propertyKeys.user(DOCUMENT.userId)))
    .toEqual({ properties: [{ ...PROPERTIES[0], address: "서울시 새 주소" }, PROPERTIES[1]] });
  expect(screen.getByText("수정 예정인 건물 정보가 최신 정보와 다릅니다.")).toBeInTheDocument();
});

test("기간 중복 확인창을 연 동안 건물 정보가 바뀌면 승인해도 이전 화면 값으로 건물을 고치지 않는다", async () => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  mockRegister.mockImplementationOnce(async () => {
    // 첫 등록이 거절되는 사이 다른 곳에서 주소를 입력했다.
    mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: "서울시 새 주소" }, PROPERTIES[1]] });
    throw overlapError();
  });
  await prepareRegistration();
  await applyProperty("바뀐 이름", "");
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  const dialog = (await screen.findByRole("button", { name: "겹쳐도 등록" })).closest('[role="dialog"]') as HTMLElement;
  expect(mockRegister.mock.calls[0][1]).toMatchObject({ propertyId: DOCUMENT.propertyId, propertyUpdate: { name: "바뀐 이름", address: null } });
  fireEvent.click(within(dialog).getByRole("button", { name: "겹쳐도 등록" }));
  expect(await screen.findByText("건물 정보가 바뀌어 등록하지 않았습니다.")).toBeInTheDocument();
  expect(await screen.findByText("수정 예정인 건물 정보가 최신 정보와 다릅니다.")).toBeInTheDocument();
  expect(mockRegister).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeDisabled();
});

test("기간 중복 확인창을 연 뒤 서버의 건물 정보만 바뀌어도 승인할 때 다시 읽어 이전 화면 값으로 건물을 고치지 않는다", async () => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  mockRegister.mockRejectedValueOnce(overlapError());
  await prepareRegistration();
  await applyProperty("바뀐 이름", "");
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  const dialog = (await screen.findByRole("button", { name: "겹쳐도 등록" })).closest('[role="dialog"]') as HTMLElement;
  // 첫 거절 뒤 화면이 건물 목록을 다시 불러온 다음에야 다른 곳에서 주소를 입력해, 화면의 목록은 이전 값 그대로다.
  await waitFor(() => expect(client.getQueryState(propertyKeys.user(DOCUMENT.userId))?.isInvalidated).toBe(false));
  await waitFor(() => expect(client.isFetching({ queryKey: propertyKeys.user(DOCUMENT.userId) })).toBe(0));
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: "서울시 새 주소" }, PROPERTIES[1]] });
  fireEvent.click(within(dialog).getByRole("button", { name: "겹쳐도 등록" }));
  expect(await screen.findByText("건물 정보가 바뀌어 등록하지 않았습니다.")).toBeInTheDocument();
  expect(mockRegister).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
});

test("건물을 확인하는 동안 다른 화면이 같은 건물 목록 조회를 취소해도 이전 목록으로 확인을 통과하지 않는다", async () => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  await prepareRegistration();
  await applyProperty("바뀐 이름", "");
  // 등록 직전 확인 조회가 진행되는 동안 다른 곳에서 주소를 입력했다.
  let resolveCheck: (() => void) | undefined;
  mockProperties.mockImplementationOnce(() => new Promise((resolve) => {
    resolveCheck = () => resolve({ properties: [{ ...PROPERTIES[0], address: "서울시 새 주소" }, PROPERTIES[1]] });
  }));
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(resolveCheck).toBeDefined());
  // 같은 유저의 다른 계약서를 등록하는 화면이 건물 목록 조회를 취소한다.
  await act(async () => {
    await client.cancelQueries({ queryKey: propertyKeys.user(DOCUMENT.userId) });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(mockRegister).not.toHaveBeenCalled();
  await act(async () => { resolveCheck!(); });
  expect(await screen.findByText("건물 정보가 바뀌어 등록하지 않았습니다.")).toBeInTheDocument();
  expect(mockRegister).not.toHaveBeenCalled();
});

test.each(["최초 등록", "중복 승인 재시도"] as const)("%s 전에 건물을 확인하는 동안 검수 화면을 떠나면 등록하지 않고 늦은 확인 결과로 다른 화면의 건물 목록을 바꾸지 않는다", async (path) => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  if (path === "중복 승인 재시도") mockRegister.mockRejectedValueOnce(overlapError());
  await prepareRegistration();
  await applyProperty("바뀐 이름", "");
  let resolveCheck: (() => void) | undefined;
  const holdCheck = () => mockProperties.mockImplementationOnce(() => new Promise((resolve) => {
    resolveCheck = () => resolve({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  }));
  if (path === "최초 등록") holdCheck();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  if (path === "중복 승인 재시도") {
    const dialog = (await screen.findByRole("button", { name: "겹쳐도 등록" })).closest('[role="dialog"]') as HTMLElement;
    // 첫 거절 뒤 화면이 다시 불러오는 건물 목록 조회가 끝난 다음, 승인 직전 확인 조회만 붙잡는다.
    await waitFor(() => expect(client.isFetching({ queryKey: propertyKeys.user(DOCUMENT.userId) })).toBe(0));
    holdCheck();
    fireEvent.click(within(dialog).getByRole("button", { name: "겹쳐도 등록" }));
  }
  await waitFor(() => expect(resolveCheck).toBeDefined());
  leaveReview();
  // 사용자 상세에서 주소를 고치고 다시 읽은 목록이 캐시에 있고, 그 화면이 목록을 한 번 더 읽는 중이다. 이탈한 검수 화면의
  // 확인 결과는 이보다 오래됐으므로 캐시를 덮지 않고 진행 중인 조회도 취소하지 않는다.
  const newer = { properties: [{ ...PROPERTIES[0], address: "서울시 최신 주소" }, PROPERTIES[1]] };
  const newest = { properties: [{ ...PROPERTIES[0], address: "서울시 다시 읽은 주소" }, PROPERTIES[1]] };
  client.setQueryData(propertyKeys.user(DOCUMENT.userId), newer);
  let releaseOther: (() => void) | undefined;
  const otherFetch = client.query({
    queryKey: propertyKeys.user(DOCUMENT.userId), staleTime: 0,
    queryFn: () => new Promise<typeof newest>((resolve) => { releaseOther = () => resolve(newest); }),
  });
  await act(async () => {
    resolveCheck!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(client.getQueryData(propertyKeys.user(DOCUMENT.userId))).toEqual(newer);
  expect(client.isFetching({ queryKey: propertyKeys.user(DOCUMENT.userId) })).toBe(1);
  await act(async () => {
    releaseOther!();
    await otherFetch;
  });
  expect(mockRegister).toHaveBeenCalledTimes(path === "최초 등록" ? 0 : 1);
  expect(client.getQueryData(propertyKeys.user(DOCUMENT.userId))).toEqual(newest);
  expect(onBack).not.toHaveBeenCalled();
});

test("건물을 확인하는 동안 검수 화면을 떠난 뒤 확인이 실패하면 등록하지 않고 다른 화면의 건물 목록을 다시 조회하게 하지 않는다", async () => {
  mockProperties.mockResolvedValue({ properties: [{ ...PROPERTIES[0], address: undefined }, PROPERTIES[1]] });
  await prepareRegistration();
  await applyProperty("바뀐 이름", "");
  let failCheck: (() => void) | undefined;
  mockProperties.mockImplementationOnce(() => new Promise((_resolve, reject) => {
    failCheck = () => reject(new AxiosError("Network Error", AxiosError.ERR_NETWORK));
  }));
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(failCheck).toBeDefined());
  leaveReview();
  await act(async () => {
    failCheck!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(client.getQueryState(propertyKeys.user(DOCUMENT.userId))?.isInvalidated).toBe(false);
  expect(mockRegister).not.toHaveBeenCalled();
  expect(screen.queryByText("건물 정보를 확인하지 못해 등록하지 않았습니다.")).not.toBeInTheDocument();
});

// 같은 계약서를 다시 연 화면이 등록 결과를 반영한 상세를 받기 전에 검수 대기 입력을 열면, 상세가 오는 순간 입력한 값이
// 사라진다. 이어받은 등록의 응답과 다시 받는 상세 조회를 따로 붙잡아 그 사이 입력 화면이 열리지 않는지 본다.
test.each([
  ["이어받은 등록이 성공하면", "등록", "success", "during"],
  ["이어받은 등록의 응답을 잃으면", "등록", "lost", "during"],
  ["등록이 성공한 뒤 다시 열면", "등록", "success", "after"],
  ["등록 응답을 잃은 뒤 다시 열면", "등록", "lost", "after"],
  ["이어받은 반려가 성공하면", "반려", "success", "during"],
  ["이어받은 반려의 응답을 잃으면", "반려", "lost", "during"],
] as const)("%s 다시 받은 상세로만 입력을 연다", async (_label, action, outcome, reopen) => {
  await prepareRegistration();
  applyOperationalStaleTime();
  const decision = holdDecision(action, outcome);
  await submitDecision(action);
  await waitFor(() => expect(decision.settle).toBeDefined());
  leaveReview();
  // 이후 상세 조회는 붙잡아 둔다. 서버는 등록·반려를 마쳤다.
  let releaseDetail: (() => void) | undefined;
  mockDocument.mockImplementation(() => new Promise((resolve) => { releaseDetail = () => resolve(DECIDED[action]); }));
  const reopenReview = () => rerenderPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} />);
  if (reopen === "during") {
    reopenReview();
    expect(screen.getByText(`${action} 결과를 확인하는 중입니다.`)).toBeInTheDocument();
    await renderOutsideAct(() => decision.settle!());
  } else {
    await act(async () => decision.settle!());
    reopenReview();
  }
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(screen.getByText(/^(등록 결과|반려 결과|최신 계약서 상태)를 확인하는 중입니다\.$/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "계약 등록" })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("세입자 이름")).not.toBeInTheDocument();

  await act(async () => releaseDetail!());
  await expectDecidedView(action);
  expect(onBack).not.toHaveBeenCalled();
});

// 목록은 처리된 계약서로 보여 주지만 캐시의 상세는 처리 전 그대로다. 운영에서는 받은 상세를 60초 동안 새 데이터로 본다.
test.each(["등록", "반려"] as const)("다른 관리자가 %s한 계약서를 60초 안에 다시 열면 상세를 다시 받아 처리된 상태로 연다", async (action) => {
  renderReview();
  applyOperationalStaleTime();
  expect(await screen.findByLabelText("세입자 이름")).toBeEnabled();
  leaveReview();

  mockDocument.mockResolvedValue(DECIDED[action]);
  rerenderPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} />);
  expect(screen.queryByLabelText("세입자 이름")).not.toBeInTheDocument();
  await expectDecidedView(action);
  expect(mockDocument).toHaveBeenCalledTimes(2);
});

test("다시 연 화면은 다시 받는 상세 조회가 실패하면 입력을 열지 않고, 다시 조회해 최신 상태를 받은 뒤 연다", async () => {
  let settle: (() => void) | undefined;
  mockRegister.mockImplementationOnce(() => new Promise((resolve) => {
    settle = () => resolve({ documentId: DOCUMENT.documentId, status: "REGISTERED", tenantId: TENANT.tenantId, uploadStatus: "SUBMITTED" });
  }));
  await prepareRegistration();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(settle).toBeDefined());
  leaveReview();
  await act(async () => settle!());
  mockDocument.mockRejectedValueOnce(new AxiosError("Network Error", AxiosError.ERR_NETWORK));
  rerenderPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} />);
  expect(await screen.findByText("최신 계약서 상태를 확인하지 못해 입력을 열지 않았습니다.")).toBeInTheDocument();
  expect(screen.getByText("최신 계약서 상태를 불러오지 못했습니다.")).toBeInTheDocument();
  expect(screen.queryByLabelText("세입자 이름")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "계약 등록" })).not.toBeInTheDocument();

  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  fireEvent.click(screen.getByRole("button", { name: "다시 조회" }));
  await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue(TENANT.name));
  expect(screen.queryByText("최신 계약서 상태를 확인하지 못해 입력을 열지 않았습니다.")).not.toBeInTheDocument();
});

test.each([
  ["등록이 성공하기", "등록", "success"],
  ["등록 응답을 잃기", "등록", "lost"],
  ["반려가 성공하기", "반려", "success"],
  ["반려 응답을 잃기", "반려", "lost"],
] as const)("%s 전에 시작한 상세 조회가 그 뒤에 끝나도, 다시 열면 그 이전 상태로 입력을 열지 않고 최신 상세를 받는다", async (_label, action, outcome) => {
  await prepareRegistration();
  applyOperationalStaleTime();
  const decision = holdDecision(action, outcome);
  await submitDecision(action);
  await waitFor(() => expect(decision.settle).toBeDefined());
  // 응답을 기다리는 동안 다시 읽은 상세는 처리 전 상태를 받는다. 그 조회가 끝나기 전에 화면을 떠나고 처리가 끝난다.
  let releaseOld: (() => void) | undefined;
  mockDocument.mockImplementationOnce(() => new Promise((resolve) => { releaseOld = () => resolve(DOCUMENT); }));
  await act(async () => { void client.invalidateQueries({ queryKey: contractDocumentKeys.detail(DOCUMENT.documentId) }); });
  await waitFor(() => expect(releaseOld).toBeDefined());
  leaveReview();
  await act(async () => decision.settle!());
  await act(async () => {
    releaseOld!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  mockDocument.mockResolvedValue(DECIDED[action]);
  const detailCalls = mockDocument.mock.calls.length;
  rerenderPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} />);
  expect(screen.queryByRole("button", { name: "계약 등록" })).not.toBeInTheDocument();
  await expectDecidedView(action);
  expect(mockDocument.mock.calls.length).toBeGreaterThan(detailCalls);
});

test("60초가 지난 검수 대기 상세로 다시 열면 마운트 직후 다시 받는 상세로만 입력을 연다", async () => {
  renderReview();
  expect(await screen.findByRole("button", { name: "계약 등록" })).toBeInTheDocument();
  client.setDefaultOptions({ queries: { retry: false, staleTime: 60_000 }, mutations: { retry: false } });
  leaveReview();
  // 다른 관리자가 그사이 등록을 마쳤다. 캐시에는 65초 전에 받은 검수 대기 상세가 남아 있다.
  client.setQueryData(contractDocumentKeys.detail(DOCUMENT.documentId), DOCUMENT, { updatedAt: Date.now() - 65_000 });
  let releaseDetail: (() => void) | undefined;
  mockDocument.mockImplementationOnce(() => new Promise((resolve) => {
    releaseDetail = () => resolve({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  }));
  rerenderPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} />);
  expect(screen.getByText("최신 계약서 상태를 확인하는 중입니다.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "계약 등록" })).not.toBeInTheDocument();
  await waitFor(() => expect(releaseDetail).toBeDefined());

  await act(async () => releaseDetail!());
  await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue(TENANT.name));
  expect(screen.queryByRole("button", { name: "계약 등록" })).not.toBeInTheDocument();
});

test("이어받은 등록을 기다리는 동안에는 캐시가 반려 상태여도 반려 안내보다 결과 확인 안내를 먼저 보여 준다", async () => {
  let settle: (() => void) | undefined;
  mockRegister.mockImplementationOnce(() => new Promise((resolve) => {
    settle = () => resolve({ documentId: DOCUMENT.documentId, status: "REGISTERED", tenantId: TENANT.tenantId, uploadStatus: "SUBMITTED" });
  }));
  await prepareRegistration();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(settle).toBeDefined());
  leaveReview();
  client.setQueryData(contractDocumentKeys.detail(DOCUMENT.documentId), { ...DOCUMENT, status: "REJECTED" });
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  rerenderPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} />);
  expect(screen.getByText("등록 결과를 확인하는 중입니다.")).toBeInTheDocument();
  expect(screen.queryByText("반려된 계약서입니다.")).not.toBeInTheDocument();

  await act(async () => settle!());
  await waitFor(() => expect(screen.getByLabelText("세입자 이름")).toHaveValue(TENANT.name));
});

test("다시 연 화면이 이어받은 등록이 실패하면 입력을 열고, 그 화면에서 다시 등록하는 동안에는 입력과 중복 확인을 그대로 둔다", async () => {
  let fail: (() => void) | undefined;
  mockRegister.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(conflict("등록할 수 없는 상태입니다.")); }));
  await prepareRegistration();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(fail).toBeDefined());
  leaveReview();
  rerenderPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} />);
  expect(await screen.findByText("등록 결과를 확인하는 중입니다.")).toBeInTheDocument();
  await act(async () => fail!());

  await applyDraft();
  let overlap: (() => void) | undefined;
  mockRegister.mockImplementationOnce(() => new Promise((_, reject) => { overlap = () => reject(overlapError()); }));
  fireEvent.click(await screen.findByRole("button", { name: "계약 등록" }));
  await waitFor(() => expect(overlap).toBeDefined());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(screen.queryByText("등록 결과를 확인하는 중입니다.")).not.toBeInTheDocument();
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("홍길동");
  await act(async () => overlap!());
  expect(await screen.findByRole("button", { name: "겹쳐도 등록" })).toBeInTheDocument();
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("홍길동");
  expect(mockRegister).toHaveBeenCalledTimes(2);
});

test.each(["등록", "반려"] as const)("%s 응답을 기다리는 동안 같은 계약서를 다시 열면 응답을 받을 때까지 입력을 열지 않고 다른 계약서는 그대로 검수한다", async (action) => {
  const decision = holdDecision(action, "success");
  mockDocument.mockImplementation(async (documentId) => ({ ...DOCUMENT, documentId }));
  await prepareRegistration();
  await submitDecision(action);
  await waitFor(() => expect(decision.settle).toBeDefined());
  leaveReview();

  // 다른 계약서는 이 요청과 관계없이 입력할 수 있다.
  rerenderPage(<ContractDocumentReview documentId="document-2" onBack={onBack} />);
  expect(await screen.findByLabelText("세입자 이름")).toBeEnabled();
  expect(screen.queryByText(`${action} 결과를 확인하는 중입니다.`)).not.toBeInTheDocument();
  leaveReview();

  // 같은 계약서를 다시 열면 캐시의 상세는 아직 검수 대기지만 응답을 받기 전에는 입력을 열지 않는다.
  rerenderPage(<ContractDocumentReview documentId={DOCUMENT.documentId} onBack={onBack} />);
  expect(await screen.findByText(`${action} 결과를 확인하는 중입니다.`)).toBeInTheDocument();
  expect(screen.queryByLabelText("세입자 이름")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "계약 등록" })).not.toBeInTheDocument();

  mockDocument.mockImplementation(async (documentId) => ({ ...DECIDED[action], documentId }));
  await act(async () => decision.settle!());
  await expectDecidedView(action);
  expect(screen.queryByText(`${action} 결과를 확인하는 중입니다.`)).not.toBeInTheDocument();
  expect(document.querySelector(".ant-notification-notice-title")).toBeNull();
  expect(onBack).not.toHaveBeenCalled();
});

test.each(["등록", "반려"] as const)("%s 응답을 기다리는 동안 검수 화면을 떠나면 늦게 받은 완료를 다른 화면에 알리거나 목록으로 옮기지 않는다", async (action) => {
  await prepareRegistration();
  const decision = holdDecision(action, "success");
  await submitDecision(action);
  await waitFor(() => expect(decision.settle).toBeDefined());
  leaveReview();
  await act(async () => {
    decision.settle!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(onBack).not.toHaveBeenCalled();
  expect(screen.queryByText(action === "등록" ? "임차인 등록이 완료되었습니다." : "계약서를 반려했습니다.")).not.toBeInTheDocument();
});

test("중복 확인을 취소하면 건물 초안과 입력을 유지하고 다음 저장을 새로 확인한다", async () => {
  mockRegister.mockRejectedValue(overlapError());
  await prepareRegistration();
  await applyProperty("유지할 건물", "유지할 주소");
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  const dialog = (await screen.findByRole("button", { name: "겹쳐도 등록" })).closest('[role="dialog"]') as HTMLElement;
  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mockRegister).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
  expect(screen.getByLabelText("세입자 이름")).toHaveValue(VALUES.name);
  expect(screen.getByText("수정 예정")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "다음 입력" } });
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  (await screen.findByRole("button", { name: "겹쳐도 등록" })).closest('[role="dialog"]') as HTMLElement;
  expect(mockRegister).toHaveBeenCalledTimes(2);
  expect(mockRegister.mock.calls[1][1]).toMatchObject({ name: "다음 입력", propertyUpdate: { name: "유지할 건물", address: "유지할 주소" } });
  expect(mockRegister.mock.calls[1][1]).not.toHaveProperty("allowContractOverlap");
});

test("승인 후에도 중복 오류가 오면 확인창을 반복하지 않고 저장 오류와 입력을 유지한다", async () => {
  mockRegister.mockRejectedValue(overlapError());
  await prepareRegistration();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  const dialog = (await screen.findByRole("button", { name: "겹쳐도 등록" })).closest('[role="dialog"]') as HTMLElement;
  fireEvent.click(within(dialog).getByRole("button", { name: "겹쳐도 등록" }));
  expect(await screen.findByText("저장 실패")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mockRegister).toHaveBeenCalledTimes(2);
  expect(onBack).not.toHaveBeenCalled();
  expect(screen.getByLabelText("세입자 이름")).toHaveValue(VALUES.name);
  expect(screen.getByRole("button", { name: "계약 등록" })).toBeEnabled();
});

test.each([
  [400, "/problems/tenant-room-number-duplicated"],
  [403, "/problems/tenant-room-number-duplicated"],
  [500, "/problems/tenant-room-number-duplicated"],
  [409, "/problems/contract-document-already-registered"],
])("다른 오류(%s, %s)는 기간 중복 승인 없이 기존 오류를 표시한다", async (status, type) => {
  mockRegister.mockRejectedValueOnce(overlapError(status, type));
  await prepareRegistration();
  fireEvent.click(screen.getByRole("button", { name: "계약 등록" }));
  // 5xx는 서버에서 등록이 끝난 뒤 응답만 실패했을 수 있다.
  expect(await screen.findByText(status >= 500 ? "등록 결과를 확인하지 못했습니다." : "저장 실패")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(mockRegister).toHaveBeenCalledTimes(1);
});

test("등록된 계약서의 임차인 수정도 동일 요청의 기간 중복을 확인하고 재시도한다", async () => {
  mockDocument.mockResolvedValue({ ...DOCUMENT, status: "REGISTERED", tenantId: TENANT.tenantId });
  mockUpdateTenant.mockRejectedValueOnce(overlapError());
  renderReview();
  const name = await screen.findByLabelText("세입자 이름");
  fireEvent.change(name, { target: { value: "수정할 이름" } });
  const update = screen.getByRole("button", { name: "수정" });
  await waitFor(() => expect(update).toBeEnabled());
  fireEvent.click(update);
  const dialog = (await screen.findByRole("button", { name: "겹쳐도 수정" })).closest('[role="dialog"]') as HTMLElement;
  const request = mockUpdateTenant.mock.calls[0][1];
  fireEvent.click(within(dialog).getByRole("button", { name: "겹쳐도 수정" }));
  await waitFor(() => expect(mockUpdateTenant).toHaveBeenCalledTimes(2));
  expect(mockUpdateTenant.mock.calls[1]).toEqual([TENANT.tenantId, { ...request, allowContractOverlap: true }]);
  expect(await screen.findByText("임차인 정보가 수정되었습니다.")).toBeInTheDocument();
});


test("등록 불가 사유는 실제 필수 정보 조건을 설명하고 원본 조회 실패만으로 등록을 막지 않는다", async () => {
  mockFiles.mockRejectedValue(new Error("missing original"));
  mockDraft.mockResolvedValue({ documentId: DOCUMENT.documentId, values: VALUES });
  renderReview();
  const registration = await screen.findByRole("button", { name: "계약 등록" });
  await waitFor(() => expect(registration).toHaveAccessibleDescription(/필요: .*세입자 이름.*연락처.*계약 시작일/));
  expect(registration).toBeDisabled();
  await applyDraft();
  await waitFor(() => expect(registration).toBeEnabled());
  expect(registration).not.toHaveAttribute("aria-describedby");
  expect(mockRegister).not.toHaveBeenCalled();
});


test("실제 필수 값을 직접 입력하면 누락 안내가 사라지고 등록할 수 있다", async () => {
  renderReview();
  const registration = await screen.findByRole("button", { name: "계약 등록" });
  await waitFor(() => expect(registration).toHaveAccessibleDescription(/필요: 호실.*세입자 이름.*연락처.*계약 시작일/));
  expect(screen.getByLabelText("세입자 이름")).toHaveValue("");
  expect(screen.getByLabelText("호실")).toHaveValue("");
  await act(async () => {
    fireEvent.change(screen.getByLabelText("호실"), { target: { value: "123" } });
    fireEvent.change(screen.getByLabelText("세입자 이름"), { target: { value: "직접 입력한 임차인" } });
    fireEvent.change(screen.getByLabelText("연락처"), { target: { value: "010-1234-5678" } });
    const start = screen.getByLabelText("계약 시작일");
    fireEvent.focus(start); fireEvent.change(start, { target: { value: "2026-10-05" } }); fireEvent.blur(start);
    const end = screen.getByLabelText("계약 종료일");
    fireEvent.focus(end); fireEvent.change(end, { target: { value: "2027-10-04" } }); fireEvent.blur(end);
    fireEvent.change(screen.getByLabelText("납부일"), { target: { value: "25" } });
  });
  await waitFor(() => expect(registration).toBeEnabled());
  expect(registration).not.toHaveAttribute("aria-describedby");
  await act(async () => { fireEvent.change(screen.getByLabelText("연락처"), { target: { value: "" } }); });
  await waitFor(() => expect(registration).toHaveAccessibleDescription("필요: 연락처"));
  expect(registration).toBeDisabled();
  // 비활성 사유는 상시 문단 대신 등록 버튼에 마우스를 올렸을 때만 툴팁으로 보인다.
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  fireEvent.mouseEnter(registration.parentElement!);
  expect(await screen.findByRole("tooltip")).toHaveTextContent("필요: 연락처");
  await act(async () => { fireEvent.change(screen.getByLabelText("연락처"), { target: { value: "010-1234-5678" } }); });
  await waitFor(() => expect(registration).toBeEnabled());
  fireEvent.click(registration);
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith(DOCUMENT.documentId, expect.objectContaining({
    name: "직접 입력한 임차인", roomNumber: "123", phone: "010-1234-5678", startDate: "2026-10-05", endDate: "2027-10-04", paymentDay: 25,
  })));
});
