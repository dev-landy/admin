import "@/test-utils/antd";

import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, ConfigProvider } from "antd";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import FcmPage from "@/app/(admin)/fcm/page";
import { SessionRecordsProvider } from "@/components/SessionRecords";
import { FcmTestSendModal } from "@/features/users/components/FcmTestSendModal";

const mockSend = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockSearch = "";
const mockFetchTokens = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace }), useSearchParams: () => new URLSearchParams(mockSearch) }));
jest.mock("@/features/users/api", () => ({ fetchUserFcmTokens: (id: number, params: unknown) => mockFetchTokens(id, params),  fetchUser: jest.fn(async (userId: number) => ({ userId, email: `user${userId}@example.com` })), fetchUsers: jest.fn(async (params: { keyword?: string; userId?: number }) => ({ users: params.keyword === "77" || params.userId === 77 ? [{ userId: 77, email: "user77@example.com", phone: "010-****-1234" }] : [] })) }));

// 화면을 옮겨도 로그인한 동안 남는 기록은 관리자 영역이 제공한다.
function adminPage(client: QueryClient, page: ReactNode) {
  return <QueryClientProvider client={client}><ConfigProvider theme={{ token: { motion: false } }}><App><SessionRecordsProvider>{page}</SessionRecordsProvider></App></ConfigProvider></QueryClientProvider>;
}

function renderFcmPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { ...render(adminPage(client, <FcmPage />)), client };
}

// 바뀐 주소를 Next가 화면에 반영하는 과정을 흉내 낸다.
function rerenderFcmPage(view: ReturnType<typeof renderFcmPage>) {
  view.rerender(adminPage(view.client, <FcmPage />));
}

// 실제 발송 훅을 거쳐 거절 뒤 등록 기기 목록 재조회까지 화면에서 확인한다.
jest.mock("@/features/fcm/api", () => ({
  ...jest.requireActual("@/features/fcm/api"),
  sendToToken: (request: unknown) => mockSend(request),
}));

function tokenNotFound(): AxiosError {
  return new AxiosError("not found", undefined, undefined, undefined, {
    data: { type: "/problems/fcm-token-not-found", title: "Not Found", status: 404, detail: "FCM 토큰을 찾을 수 없습니다." },
    status: 404,
    statusText: "Not Found",
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockReplace.mockReset();
  mockSearch = "";
  mockSend.mockReset();
  mockFetchTokens.mockReset().mockImplementation(async (id: number, params: { fcmTokenId?: number }) => ({ fcmTokens: params.fcmTokenId !== undefined && params.fcmTokenId !== 12 ? [] : [{ fcmTokenId: 12, userId: id, platform: "ANDROID", value: "masked***token", createdAt: "2026-10-01T09:00:00", updatedAt: "2026-10-04T09:00:00" }], page: 0, size: 20, totalElements: params.fcmTokenId !== undefined && params.fcmTokenId !== 12 ? 0 : 1 }));
});

test("유저를 고르기 전에는 등록 기기를 조회하거나 발송하지 않는다", () => {
  renderFcmPage();
  expect(screen.getByRole("combobox", { name: "유저" })).toBeEnabled();
  expect(screen.getByRole("combobox", { name: "등록 기기" })).toBeDisabled();
  expect(mockFetchTokens).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
});

async function chooseUser() {
  const user = screen.getByRole("combobox", { name: "유저" });
  fireEvent.mouseDown(user); fireEvent.change(user, { target: { value: "77" } });
  fireEvent.click(await screen.findByText("user77@example.com · 010-****-1234 · #77", { selector: ".ant-select-item-option-content" }));
  await waitFor(() => expect(mockFetchTokens).toHaveBeenCalledWith(77, expect.objectContaining({ page: 1, size: 20 })));
}
async function chooseDevice() {
  await waitFor(() => expect(screen.getByRole("combobox", { name: "등록 기기" })).toBeEnabled());
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "등록 기기" }));
  fireEvent.click(await screen.findByText(/Android · 토큰 #12 · 최근/, { selector: ".ant-select-item-option-content" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeEnabled());
}

test("FCM 유저 검색 후 같은 화면에서 등록 기기를 선택하며 메시지 초안과 대상 URL을 보존한다", async () => {
  renderFcmPage();
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "대상 선택 전 초안" } });
  await chooseUser(); await chooseDevice();
  expect(screen.getByText("기기 토큰 masked***token")).toBeVisible();
  expect(screen.getByLabelText("제목")).toHaveValue("대상 선택 전 초안");
  expect(mockPush).not.toHaveBeenCalled();
  const target = new URL(mockReplace.mock.calls.at(-1)[0], "https://admin.test");
  expect(target.pathname).toBe("/fcm");
  expect(target.searchParams.get("userId")).toBe("77");
  expect(target.searchParams.get("fcmTokenId")).toBe("12");
  expect(mockSend).not.toHaveBeenCalled();
});

test("검증된 기기·내용을 확인한 뒤 한 번 발송하고 요청 중 취소를 잠그며 응답을 잃으면 확인을 닫고 초안으로 다시 확인해 보낸다", async () => {
  let reject!: (error: Error) => void;
  const request = new Promise<never>((_, fail) => { reject = fail; });
  mockSend.mockReturnValueOnce(request).mockResolvedValueOnce({ messageId: "mock-message" });
  renderFcmPage();
  await chooseUser(); await chooseDevice();
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  expect(await screen.findByText("제목을 입력하세요.")).toBeVisible();
  expect(mockSend).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "테스트" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "본문" } });
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  const dialog = await screen.findByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" });
  await waitFor(() => expect(dialog).toBeVisible());
  expect(within(dialog).getByText("유저 #77 · Android · 토큰 #12")).toBeVisible();
  expect(mockSend).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "발송" }));
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "취소" })).toBeDisabled());
  expect(screen.getByLabelText("제목")).toBeDisabled();
  fireEvent.keyDown(dialog, { key: "Escape", code: "Escape", keyCode: 27 });
  fireEvent.click(within(dialog).getByRole("button", { name: "발송" }));
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend).toHaveBeenCalledWith({ fcmTokenId: 12, expectedUserId: 77, title: "테스트", body: "본문" });
  await act(async () => { reject(new Error("network")); await request.catch(() => undefined); });
  // 응답을 잃으면 인앱 알림이 이미 저장됐을 수 있으므로 같은 확인 창에서 바로 다시 보내지 못하게 하고, 안내는 화면에 남긴다.
  expect(await screen.findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(screen.getByText("인앱 알림이 이미 저장됐을 수 있으니 알림 목록에서 확인한 뒤 다시 보내세요.")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" })).not.toBeInTheDocument());
  expect(screen.getByLabelText("제목")).toHaveValue("테스트");
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  const retryDialog = await screen.findByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" });
  expect(within(retryDialog).getByText("이전 발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  await act(async () => { fireEvent.click(within(retryDialog).getByRole("button", { name: "다시 발송" })); });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mockSend).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText("제목")).toHaveValue("");
  expect(screen.queryByText("발송 결과를 확인하지 못했습니다.")).not.toBeInTheDocument();
});

test("확인 뒤 토큰이 다른 유저의 기기가 되어 거절되면 이유를 알리고 확인을 닫은 뒤 등록 기기 목록을 다시 불러온다", async () => {
  let moved = false;
  mockFetchTokens.mockImplementation(async (id: number) => ({
    fcmTokens: moved ? [] : [{ fcmTokenId: 12, userId: id, platform: "ANDROID", value: "masked***token", createdAt: "2026-10-01T09:00:00", updatedAt: "2026-10-04T09:00:00" }],
    page: 0, size: 20, totalElements: moved ? 0 : 1,
  }));
  mockSend.mockImplementationOnce(async () => { moved = true; throw tokenNotFound(); });
  renderFcmPage();
  await chooseUser(); await chooseDevice();
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "테스트" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "본문" } });
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  const dialog = await screen.findByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" });
  await waitFor(() => expect(dialog).toBeVisible());
  const fetchesBeforeSend = mockFetchTokens.mock.calls.length;
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "발송" })); });
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend).toHaveBeenCalledWith({ fcmTokenId: 12, expectedUserId: 77, title: "테스트", body: "본문" });
  expect(await screen.findByText("FCM 토큰을 찾을 수 없습니다.")).toBeInTheDocument();
  expect(screen.getByText("인앱 알림도 저장하지 않았습니다. 등록 기기 목록을 다시 불러오니 발송 대상을 다시 확인하세요.")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" })).not.toBeInTheDocument());
  // 다시 불러온 목록에 토큰이 없으므로 같은 대상으로는 다시 발송할 수 없고, 메시지 초안은 남는다.
  expect(await screen.findByText("이 유저의 활성 등록 기기가 없습니다.")).toBeVisible();
  expect(mockFetchTokens.mock.calls.length).toBeGreaterThan(fetchesBeforeSend);
  expect(mockFetchTokens).toHaveBeenLastCalledWith(77, expect.objectContaining({ page: 1, size: 20 }));
  expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeDisabled();
  expect(screen.getByLabelText("제목")).toHaveValue("테스트");
  expect(mockSend).toHaveBeenCalledTimes(1);
});

test("등록 기기를 불러오지 못하면 서버 설명과 함께 알리고 발송하지 않는다", async () => {
  mockFetchTokens.mockRejectedValue(new AxiosError("server error", undefined, undefined, undefined, {
    data: { type: "/problems/internal-error", title: "Internal Server Error", status: 500, detail: "서버 내부에 오류가 발생했습니다" },
    status: 500, statusText: "Internal Server Error", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  }));
  mockSearch = "userId=77";
  renderFcmPage();
  expect(await screen.findByText("등록 기기를 불러오지 못했습니다.")).toBeVisible();
  expect(screen.getByText("서버 내부에 오류가 발생했습니다")).toBeVisible();
  expect(screen.queryByText("Internal Server Error")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeDisabled();
});

test.each(["11.6", "1,2", "1e1"])("토큰 ID %s는 다른 ID로 바꿔 조회하지 않고 거절한다", async (value) => {
  mockSearch = "userId=77";
  renderFcmPage();
  await waitFor(() => expect(mockFetchTokens).toHaveBeenCalledWith(77, { fcmTokenId: undefined, page: 1, size: 20 }));
  fireEvent.click(screen.getByText(/^토큰 ID 직접 조회 (펼치기|접기)$/, { selector: "summary" }));
  await waitFor(() => expect(screen.getByLabelText("FCM 토큰 ID")).toBeVisible());
  const input = screen.getByLabelText("FCM 토큰 ID");
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "이 유저의 토큰 확인" })); });
  expect(await screen.findByText("1 이상의 정수 ID를 입력하세요.")).toBeVisible();
  expect(input).toHaveValue(value);
  expect(mockFetchTokens).not.toHaveBeenCalledWith(77, expect.objectContaining({ fcmTokenId: expect.any(Number) }));
});

test("URL의 토큰 ID도 선택한 유저의 등록 목록에서 확인하고 미등록 ID는 발송하지 않는다", async () => {
  mockSearch = "userId=77&fcmTokenId=999&returnTo=%2Fusers%2F77";
  renderFcmPage();
  expect(await screen.findByText("선택한 유저에게 등록된 토큰 ID가 아닙니다.")).toBeVisible();
  expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeDisabled();
  expect(mockFetchTokens).toHaveBeenCalledWith(77, { fcmTokenId: 999, page: 1, size: 20 });
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "보존할 초안" } });
  fireEvent.click(screen.getByText(/^토큰 ID 직접 조회 (펼치기|접기)$/, { selector: "summary" }));
  await waitFor(() => expect(screen.getByLabelText("FCM 토큰 ID")).toBeVisible());
  fireEvent.change(screen.getByLabelText("FCM 토큰 ID"), { target: { value: "12" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "이 유저의 토큰 확인" })); });
  await waitFor(() => expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeEnabled());
  expect(screen.getByLabelText("제목")).toHaveValue("보존할 초안");
  const target = new URL(mockReplace.mock.calls.at(-1)[0], "https://admin.test");
  expect(target.searchParams.get("returnTo")).toBe("/users/77");
  expect(target.searchParams.get("fcmTokenId")).toBe("12");
  expect(mockSend).not.toHaveBeenCalled();
});

test("URL의 단일 토큰 조회 범위를 표시하고 전체 기기로 바로 전환해도 초안을 보존한다", async () => {
  mockSearch = "userId=77&fcmTokenId=12&returnTo=%2Fusers%2F77";
  renderFcmPage();
  await waitFor(() => expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeEnabled());
  expect(screen.getByText("토큰 #12만 조회 중")).toBeVisible();
  const showAll = screen.getByRole("button", { name: "전체 등록 기기 보기" });
  expect(showAll).toBeVisible();
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "다른 기기로 보낼 초안" } });
  fireEvent.click(showAll);
  await waitFor(() => expect(mockFetchTokens).toHaveBeenLastCalledWith(77, { fcmTokenId: undefined, page: 1, size: 20 }));
  expect(screen.queryByText("토큰 #12만 조회 중")).not.toBeInTheDocument();
  expect(screen.getByLabelText("제목")).toHaveValue("다른 기기로 보낼 초안");
  expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeDisabled();
  const url = new URL(mockReplace.mock.calls.at(-1)[0], "https://admin.test");
  expect(url.searchParams.get("userId")).toBe("77");
  expect(url.searchParams.has("fcmTokenId")).toBe(false);
  expect(url.searchParams.get("returnTo")).toBe("/users/77");
  expect(mockSend).not.toHaveBeenCalled();
});

test("등록 기기 다음 페이지를 조회하고 URL을 갱신해도 선택 범위와 메시지 초안을 유지한다", async () => {
  mockSearch = "userId=77";
  mockFetchTokens.mockImplementation(async (id: number, params: { page: number }) => ({
    fcmTokens: [{ fcmTokenId: params.page === 2 ? 32 : 12, userId: id, platform: "IOS", value: "masked***token", createdAt: "2026-10-01", updatedAt: "2026-10-04" }],
    page: params.page - 1, size: 20, totalElements: 21,
  }));
  mockReplace.mockImplementation((url: string) => { mockSearch = new URL(url, "https://admin.test").search; });
  const view = renderFcmPage();
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "두 번째 기기 초안" } });
  const next = await screen.findByRole("button", { name: "등록 기기 다음 페이지" });
  fireEvent.click(next);
  await waitFor(() => expect(mockFetchTokens).toHaveBeenLastCalledWith(77, expect.objectContaining({ page: 2 })));
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "등록 기기" }));
  fireEvent.click(await screen.findByText(/iOS · 토큰 #32 · 최근/, { selector: ".ant-select-item-option-content" }));
  rerenderFcmPage(view);
  await waitFor(() => expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeEnabled());
  expect(mockFetchTokens).toHaveBeenLastCalledWith(77, expect.objectContaining({ page: 2 }));
  expect(screen.getByLabelText("제목")).toHaveValue("두 번째 기기 초안");
  expect(new URL(mockReplace.mock.calls.at(-1)[0], "https://admin.test").searchParams.get("fcmTokenId")).toBe("32");
  expect(mockSend).not.toHaveBeenCalled();
});

test("등록 기기 테스트 발송 제목이 서버 컬럼 길이를 넘으면 확인 단계로 넘어가지 않는다", async () => {
  renderFcmPage();
  await chooseUser(); await chooseDevice();
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "가".repeat(256) } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "본문" } });
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  expect(await screen.findByText("255자 이하로 입력하세요.")).toBeVisible();
  expect(screen.queryByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" })).not.toBeInTheDocument();
  expect(mockSend).not.toHaveBeenCalled();
});

test("푸시 발송만 실패하면 확인을 닫고 인앱 알림이 이미 저장돼 재발송 시 중복된다는 안내를 다시 보내기 전까지 남긴다", async () => {
  mockSend.mockRejectedValueOnce(new AxiosError("server error", undefined, undefined, undefined, {
    data: { type: "/problems/fcm-failed", title: "Internal Server Error", status: 500, detail: "FCM 메시지 발송에 실패했습니다." },
    status: 500, statusText: "Internal Server Error", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  }));
  renderFcmPage();
  await chooseUser(); await chooseDevice();
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "테스트" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "본문" } });
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  const dialog = await screen.findByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" });
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "발송" })); });

  // 몇 초 뒤 사라지는 알림이 아니라 메시지 작성 영역에 남는 안내다.
  const composer = screen.getByRole("region", { name: "테스트 메시지 작성" });
  expect(await within(composer).findByText("푸시를 보내지 못했습니다.")).toBeInTheDocument();
  expect(within(composer).getByText("FCM 메시지 발송에 실패했습니다.")).toBeInTheDocument();
  expect(within(composer).getByText("인앱 알림은 이미 저장됐으므로 다시 보내면 같은 인앱 알림이 하나 더 저장됩니다.")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" })).not.toBeInTheDocument());
  expect(screen.getByLabelText("제목")).toHaveValue("테스트");
  expect(mockSend).toHaveBeenCalledTimes(1);
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  const retryDialog = await screen.findByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" });
  expect(within(retryDialog).getByText("이전 발송의 푸시를 보내지 못했습니다.")).toBeInTheDocument();
  expect(within(retryDialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
});

test("발송 결과 안내는 보낸 유저·기기에만 남고 요청 중 다른 기기로 옮겼다 돌아와도 늦은 결과를 보낸 기기에 남긴다", async () => {
  mockFetchTokens.mockImplementation(async (id: number, params: { fcmTokenId?: number }) => {
    const fcmTokens = [12, 13].filter((tokenId) => params.fcmTokenId === undefined || params.fcmTokenId === tokenId)
      .map((tokenId) => ({ fcmTokenId: tokenId, userId: id, platform: "ANDROID", value: `masked***${tokenId}`, createdAt: "2026-10-01T09:00:00", updatedAt: "2026-10-04T09:00:00" }));
    return { fcmTokens, page: 0, size: 20, totalElements: fcmTokens.length };
  });
  let rejectFirst!: (error: Error) => void;
  let resolveLast!: (result: { messageId: string }) => void;
  mockSend
    .mockReturnValueOnce(new Promise<never>((_, fail) => { rejectFirst = fail; }))
    .mockRejectedValueOnce(new Error("network"))
    .mockReturnValueOnce(new Promise((resolve) => { resolveLast = resolve; }));
  mockSearch = "userId=77&fcmTokenId=12";
  const view = renderFcmPage();
  const composer = screen.getByRole("region", { name: "테스트 메시지 작성" });
  async function confirmAndSend(okLabel: string) {
    await waitFor(() => expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeEnabled());
    await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
    const dialog = await screen.findByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: okLabel })); });
  }
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "테스트" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "본문" } });
  await confirmAndSend("발송");

  // 요청 중 브라우저 기록으로 다른 기기를 봤다 돌아온 뒤 응답을 잃어도 보낸 기기에 안내를 남긴다.
  mockSearch = "userId=77&fcmTokenId=13";
  rerenderFcmPage(view);
  mockSearch = "userId=77&fcmTokenId=12";
  rerenderFcmPage(view);
  await act(async () => { rejectFirst(new Error("network")); });
  expect(await within(composer).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();

  // 다른 기기에는 저장됐을 수 있는 알림이 없으므로 일반 발송이고, 그 기기의 응답 유실이 앞 기기의 안내를 지우지 않는다.
  mockSearch = "userId=77&fcmTokenId=13";
  rerenderFcmPage(view);
  await waitFor(() => expect(within(composer).queryByText("발송 결과를 확인하지 못했습니다.")).not.toBeInTheDocument());
  await confirmAndSend("발송");
  expect(await within(composer).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  mockSearch = "userId=77&fcmTokenId=12";
  rerenderFcmPage(view);
  expect(await within(composer).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  await confirmAndSend("다시 발송");

  // 다시 보낸 요청의 완료가 다른 기기로 옮긴 뒤 도착하면 보낸 기기로 돌아왔을 때 이미 발송했다고 알린다.
  mockSearch = "userId=77&fcmTokenId=13";
  rerenderFcmPage(view);
  await act(async () => { resolveLast({ messageId: "late-message" }); });
  expect(screen.queryByText("등록 토큰 테스트 발송 완료")).not.toBeInTheDocument();
  expect(within(composer).getByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  mockSearch = "userId=77&fcmTokenId=12";
  rerenderFcmPage(view);
  expect(await within(composer).findByText("이전 발송을 완료했습니다.")).toBeInTheDocument();
  expect(within(composer).getByText("messageId: late-message")).toBeInTheDocument();
  expect(within(composer).queryByText("발송 결과를 확인하지 못했습니다.")).not.toBeInTheDocument();
  expect(screen.getByLabelText("제목")).toHaveValue("테스트");
  expect(mockSend).toHaveBeenCalledTimes(3);
  expect(mockSend.mock.calls.map(([request]) => request.fcmTokenId)).toEqual([12, 13, 12]);
});

// 응답을 기다리는 발송을 하나 만들고 그 응답을 정할 함수를 돌려준다.
function holdNextSend() {
  let finish!: () => void;
  mockSend.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({ messageId: "projects/demo/messages/1" }); }));
  return () => finish();
}

test("FCM 테스트 화면에서 보낸 발송의 응답 전에 유저 상세로 옮기면 같은 기기 창에서 결과를 받기 전에는 다시 보내지 않는다", async () => {
  const finishSend = holdNextSend();
  mockSearch = "userId=77&fcmTokenId=12";
  const view = renderFcmPage();
  await waitFor(() => expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeEnabled());
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "테스트" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "본문" } });
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  const confirm = await screen.findByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" });
  await act(async () => { fireEvent.click(within(confirm).getByRole("button", { name: "발송" })); });
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));

  const onClose = jest.fn();
  view.rerender(adminPage(view.client, <FcmTestSendModal open userId={77} fcmTokenId={12} onClose={onClose} />));
  const dialog = await screen.findByRole("dialog", { name: "FCM 테스트 발송 (토큰 #12)" });
  expect(within(dialog).getByText("이전 발송의 응답을 기다리는 중입니다. 결과를 받으면 보낼 수 있습니다.")).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("제목"), { target: { value: "테스트" } });
  fireEvent.change(within(dialog).getByLabelText("내용"), { target: { value: "본문" } });
  await act(async () => { fireEvent.submit(within(dialog).getByLabelText("제목").closest("form")!); });
  expect(mockSend).toHaveBeenCalledTimes(1);
  // 다른 화면의 발송을 기다리는 동안에도 이 창은 닫을 수 있다.
  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  expect(onClose).toHaveBeenCalledTimes(1);

  await act(async () => { finishSend(); });
  expect(await within(dialog).findByText("이전 발송을 완료했습니다.")).toBeInTheDocument();
  expect(within(dialog).queryByText("이전 발송의 응답을 기다리는 중입니다. 결과를 받으면 보낼 수 있습니다.")).not.toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeEnabled();
});

test("유저 상세에서 보낸 발송의 응답 전에 FCM 테스트 화면으로 옮기면 결과를 받기 전에는 대상과 메시지를 잠근다", async () => {
  const finishSend = holdNextSend();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(adminPage(client, <FcmTestSendModal open userId={77} fcmTokenId={12} onClose={jest.fn()} />));
  const dialog = await screen.findByRole("dialog", { name: "FCM 테스트 발송 (토큰 #12)" });
  fireEvent.change(within(dialog).getByLabelText("제목"), { target: { value: "테스트" } });
  fireEvent.change(within(dialog).getByLabelText("내용"), { target: { value: "본문" } });
  await act(async () => { fireEvent.submit(within(dialog).getByLabelText("제목").closest("form")!); });
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));

  mockSearch = "userId=77&fcmTokenId=12";
  view.rerender(adminPage(client, <FcmPage />));
  await waitFor(() => expect(mockFetchTokens).toHaveBeenCalled());
  const submit = screen.getByRole("button", { name: /발송 내용 확인/ });
  expect(submit).toBeDisabled();
  expect(screen.getByText("이전 발송의 응답을 기다리는 중입니다. 결과를 받으면 보낼 수 있습니다.")).toBeInTheDocument();
  expect(screen.getByLabelText("제목")).toBeDisabled();

  await act(async () => { finishSend(); });
  expect(await within(screen.getByRole("region", { name: "테스트 메시지 작성" })).findByText("이전 발송을 완료했습니다.")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeEnabled());
  expect(mockSend).toHaveBeenCalledTimes(1);
});

test("FCM 테스트 화면에서 푸시만 실패한 결과는 유저 상세의 같은 기기 발송 창에서도 다시 보내기 전에 안내한다", async () => {
  mockSend.mockRejectedValueOnce(new AxiosError("server error", undefined, undefined, undefined, {
    data: { type: "/problems/fcm-failed", title: "Internal Server Error", status: 500, detail: "FCM 메시지 발송에 실패했습니다." },
    status: 500, statusText: "Internal Server Error", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  }));
  mockSearch = "userId=77&fcmTokenId=12";
  const view = renderFcmPage();
  await waitFor(() => expect(screen.getByRole("button", { name: "발송 내용 확인" })).toBeEnabled());
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "테스트" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "본문" } });
  await act(async () => { fireEvent.submit(screen.getByLabelText("제목").closest("form")!); });
  const confirm = await screen.findByRole("dialog", { name: "선택한 등록 기기로 발송할까요?" });
  await act(async () => { fireEvent.click(within(confirm).getByRole("button", { name: "발송" })); });
  expect(await within(screen.getByRole("region", { name: "테스트 메시지 작성" })).findByText("푸시를 보내지 못했습니다.")).toBeInTheDocument();

  // 유저 상세의 등록 기기 탭으로 옮겨 같은 기기의 테스트 발송 창을 연다.
  view.rerender(adminPage(view.client, <FcmTestSendModal open userId={77} fcmTokenId={12} onClose={jest.fn()} />));
  const dialog = await screen.findByRole("dialog", { name: "FCM 테스트 발송 (토큰 #12)" });
  expect(await within(dialog).findByText("푸시를 보내지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByText("인앱 알림은 이미 저장됐으므로 다시 보내면 같은 인앱 알림이 하나 더 저장됩니다.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
  expect(mockSend).toHaveBeenCalledTimes(1);
});
