import "@/test-utils/antd";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App, ConfigProvider } from "antd";
import { AxiosError, AxiosHeaders } from "axios";

import { NavigationGuardProvider, useNavigationGuard } from "@/components/NavigationGuard";
import { fetchUserProperties, updateProperty } from "@/features/properties/api";
import { PropertyEditModal } from "@/features/properties/components/PropertyEditModal";
import { propertyKeys } from "@/features/properties/hooks";
import type { UserPropertySummary } from "@/features/properties/types";

jest.mock("@/features/properties/api", () => ({ fetchUserProperties: jest.fn(), updateProperty: jest.fn() }));
const mockFetchUserProperties = jest.mocked(fetchUserProperties);
const mockUpdateProperty = jest.mocked(updateProperty);
const onClose = jest.fn();
const USER_ID = 1;
// 사용자 상세가 캐시에 남은 이전 목록으로 연 수정 창의 건물이다. 사용자 건물 응답에는 소유 유저가 없어 호출부가 붙인다.
const SERVER: UserPropertySummary = {
  propertyId: 3, name: "내 건물", address: "서울시 원래 주소", activeTenantCount: 1, createdAt: "2026-09-01", updatedAt: "2026-09-01",
};
// 같은 유저의 다른 건물이다. 저장할 건물을 ID로 찾는지 보도록 목록 앞에 둔다.
const OTHER: UserPropertySummary = { ...SERVER, propertyId: 2, name: "다른 건물", address: "서울시 다른 주소" };
let client: QueryClient;
let unmountPage: () => void;

// 목록의 페이지를 바꾸는 이동처럼 수정 창을 그대로 두는 같은 화면 안의 이동이다.
function NavigateWithinPage() {
  const { requestNavigation } = useNavigationGuard();
  return <button type="button" onClick={() => requestNavigation(() => undefined)}>목록의 다른 페이지로 이동</button>;
}
function openModal() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(propertyKeys.user(USER_ID), { properties: [OTHER, SERVER] });
  const { unmount } = render(<QueryClientProvider client={client}><ConfigProvider theme={{ token: { motion: false } }}><App><NavigationGuardProvider>
    <NavigateWithinPage />
    <PropertyEditModal property={{ ...SERVER, userId: USER_ID }} onClose={onClose} />
  </NavigationGuardProvider></App></ConfigProvider></QueryClientProvider>);
  unmountPage = unmount;
  return screen.getByRole("dialog");
}
function serverReturns(property: Partial<UserPropertySummary>) {
  mockFetchUserProperties.mockResolvedValue({ properties: [OTHER, { ...SERVER, ...property }] });
}
function problem(status: number, detail: string) {
  return new AxiosError("request failed", undefined, undefined, undefined, {
    data: { type: "/problems/request-failed", title: "Request Failed", detail, status },
    status, statusText: "Request Failed", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  mockUpdateProperty.mockResolvedValue({ propertyId: SERVER.propertyId, userId: USER_ID, name: "저장한 이름" });
});
afterEach(() => { client.clear(); jest.restoreAllMocks(); });

test("창을 연 뒤 주소가 바뀌었으면 이름만 고쳐도 저장하지 않고 최신 주소를 보여 주며 다시 저장할 때 주소는 보내지 않는다", async () => {
  serverReturns({ address: "서울시 최신 주소" });
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "이름만 고침" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await within(dialog).findByText("건물 정보가 바뀌어 저장하지 않았습니다.")).toBeInTheDocument();
  expect(mockFetchUserProperties).toHaveBeenCalledWith(USER_ID);
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(within(dialog).getByLabelText("건물명")).toHaveValue("이름만 고침");
  expect(within(dialog).getByLabelText("주소")).toHaveValue("서울시 최신 주소");
  expect(within(dialog).getByText("서울시 최신 주소")).toBeInTheDocument();
  expect(client.getQueryState(propertyKeys.user(USER_ID))?.isInvalidated).toBe(true);
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(mockUpdateProperty).toHaveBeenCalledWith(SERVER.propertyId, { name: "이름만 고침", address: null }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

test("주소만 고쳐도 창을 연 뒤 바뀐 건물명을 이전 이름으로 되돌리지 않는다", async () => {
  serverReturns({ name: "바뀐 이름" });
  const dialog = openModal();
  expect(within(dialog).getByText("건물 수정 · 내 건물")).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("주소"), { target: { value: "서울시 고친 주소" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await within(dialog).findByText("건물 정보가 바뀌어 저장하지 않았습니다.")).toBeInTheDocument();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(within(dialog).getByLabelText("건물명")).toHaveValue("바뀐 이름");
  expect(within(dialog).getByLabelText("주소")).toHaveValue("서울시 고친 주소");
  // 제목과 건물 정보도 다시 읽은 최신 이름을 보여 준다.
  expect(within(dialog).getByText("건물 수정 · 바뀐 이름")).toBeInTheDocument();
  expect(within(dialog).getByText("바뀐 이름")).toBeInTheDocument();
  expect(within(dialog).queryByText("내 건물")).not.toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(mockUpdateProperty).toHaveBeenCalledWith(SERVER.propertyId, { name: "바뀐 이름", address: "서울시 고친 주소" }));
});

test.each([
  ["다른 주소로 바뀌었으면", "서울시 새 주소"],
  ["이미 지워졌으면", undefined],
] as const)("주소 삭제를 선택해 저장하려다 주소가 %s, 선택을 해제하고 이름만 고쳐도 이전 주소를 보내지 않는다", async (_label, latestAddress) => {
  serverReturns({ address: latestAddress });
  const dialog = openModal();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "주소 삭제" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  expect(await within(dialog).findByText("건물 정보가 바뀌어 저장하지 않았습니다.")).toBeInTheDocument();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(within(dialog).getByLabelText("주소")).toHaveValue(latestAddress ?? "");

  fireEvent.click(within(dialog).getByRole("checkbox", { name: "주소 삭제" }));
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "새 이름" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(mockUpdateProperty).toHaveBeenCalledWith(SERVER.propertyId, { name: "새 이름", address: null }));
});

test("저장 직전 확인을 기다리는 동안 화면을 떠나면 수정을 보내지 않는다", async () => {
  let releaseCheck: (() => void) | undefined;
  mockFetchUserProperties.mockImplementation(() => new Promise((resolve) => {
    releaseCheck = () => resolve({ properties: [OTHER, SERVER] });
  }));
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "새 이름" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(releaseCheck).toBeDefined());
  unmountPage();
  await act(async () => {
    releaseCheck!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(mockUpdateProperty).not.toHaveBeenCalled();
});

function holdCheck(latest: Partial<UserPropertySummary> = {}) {
  const held: { release?: () => void } = {};
  mockFetchUserProperties.mockImplementation(() => new Promise((resolve) => {
    held.release = () => resolve({ properties: [OTHER, { ...SERVER, ...latest }] });
  }));
  return held;
}

test.each([
  ["확인한 건물이 그대로여도", {}],
  ["확인한 건물이 바뀌었어도", { address: "서울시 최신 주소" }],
])("저장 직전 확인을 기다리는 동안 수정 창을 남기는 이동을 승인하면 %s 확인을 마친 뒤 수정을 보내지 않고 알리지 않은 채 창을 닫는다", async (_label, latest) => {
  const check = holdCheck(latest);
  jest.spyOn(window, "confirm").mockReturnValue(true);
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "버릴 이름" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(check.release).toBeDefined());

  fireEvent.click(screen.getByRole("button", { name: "목록의 다른 페이지로 이동" }));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => {
    check.release!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(document.querySelector(".ant-notification-notice")).toBeNull();
  expect(screen.queryByText("건물 정보가 바뀌어 저장하지 않았습니다.")).not.toBeInTheDocument();
});

test("수정을 보낸 뒤 이동을 승인하면 응답을 받을 때까지 창을 닫지 않고 보낸 수정의 실패를 알린 뒤 닫는다", async () => {
  serverReturns({});
  let failPatch!: () => void;
  mockUpdateProperty.mockImplementation(() => new Promise((_resolve, reject) => {
    failPatch = () => reject(new AxiosError("Network Error", AxiosError.ERR_NETWORK));
  }));
  jest.spyOn(window, "confirm").mockReturnValue(true);
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "보낸 이름" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(mockUpdateProperty).toHaveBeenCalledTimes(1));

  fireEvent.click(screen.getByRole("button", { name: "목록의 다른 페이지로 이동" }));
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => { failPatch(); });
  expect(await screen.findByText("수정 실패")).toBeInTheDocument();
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("저장을 누른 직후 연 취소 확인에서 변경 내용을 버리면 확인 중인 수정을 보내지 않고 확인을 마친 뒤 창을 닫는다", async () => {
  const check = holdCheck();
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "버릴 이름" } });
  // 저장 중 표시가 반영되기 전에 취소를 눌렀다.
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  const discard = await screen.findByRole("button", { name: "변경 내용 버리기" });
  await waitFor(() => expect(check.release).toBeDefined());

  fireEvent.click(discard);
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => {
    check.release!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(document.querySelector(".ant-notification-notice")).toBeNull();
});

// 탈퇴한 유저의 건물 목록은 삭제된 건물도 돌려준다. 그 목록의 건물은 모두 활성 임차인이 없고 보존한 임차인 수가 붙는다.
test.each([
  ["조회에 실패하면", () => mockFetchUserProperties.mockRejectedValue(problem(500, "서버 내부에 오류가 발생했습니다.")),
    "건물 정보를 확인하지 못해 저장하지 않았습니다.", "서버 내부에 오류가 발생했습니다.", false],
  ["건물이 없어졌으면", () => mockFetchUserProperties.mockResolvedValue({ properties: [OTHER] }),
    "건물을 찾을 수 없어 저장하지 않았습니다.", "삭제된 건물일 수 있으니 목록을 다시 확인해 주세요.", true],
  ["건물이 삭제됐으면", () => mockFetchUserProperties.mockResolvedValue({ properties: [
    { ...OTHER, activeTenantCount: 0, retainedTenantCount: 1 },
    { ...SERVER, activeTenantCount: 0, deletedAt: "2026-12-01T09:00:00", retainedTenantCount: 0 },
  ] }),
    "건물을 찾을 수 없어 저장하지 않았습니다.", "삭제된 건물일 수 있으니 목록을 다시 확인해 주세요.", true],
] as const)("저장 직전에 다시 읽은 건물 정보를 %s 저장하지 않고 창을 닫지 않는다", async (_label, arrange, title, description, invalidated) => {
  arrange();
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "새 이름" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await screen.findByText(title)).toBeInTheDocument();
  expect(screen.getByText(description)).toBeInTheDocument();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(within(dialog).getByLabelText("건물명")).toHaveValue("새 이름");
  // 없어진 건물은 목록에서도 사라지도록 다시 조회하고, 조회 실패는 이전 목록을 그대로 둔다.
  expect(client.getQueryState(propertyKeys.user(USER_ID))?.isInvalidated).toBe(invalidated);
});
