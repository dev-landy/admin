import "@/test-utils/antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App, ConfigProvider } from "antd";
import { AxiosError, AxiosHeaders } from "axios";

import { fetchUserProperties, updateProperty } from "@/features/properties/api";
import { PropertyEditModal } from "@/features/properties/components/PropertyEditModal";
import { propertyKeys } from "@/features/properties/hooks";
import type { UserPropertySummary } from "@/features/properties/types";

jest.mock("@/features/properties/api", () => ({ fetchUserProperties: jest.fn(), updateProperty: jest.fn() }));
const mockFetchUserProperties = jest.mocked(fetchUserProperties);
const mockUpdateProperty = jest.mocked(updateProperty);
const onClose = jest.fn();
// 사용자 상세가 캐시에 남은 이전 목록으로 연 수정 창의 건물이다.
const OPENED = { propertyId: 3, userId: 1, name: "내 건물", address: "서울시 원래 주소" };
const SERVER: UserPropertySummary = { ...OPENED, activeTenantCount: 1, createdAt: "2026-09-01", updatedAt: "2026-09-01" };
let client: QueryClient;

function openModal() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(propertyKeys.user(OPENED.userId), { properties: [SERVER] });
  render(<QueryClientProvider client={client}><ConfigProvider theme={{ token: { motion: false } }}><App>
    <PropertyEditModal property={{ ...SERVER, userId: OPENED.userId }} onClose={onClose} />
  </App></ConfigProvider></QueryClientProvider>);
  return screen.getByRole("dialog");
}
function problem(status: number, detail: string) {
  return new AxiosError("request failed", undefined, undefined, undefined, {
    data: { type: "/problems/request-failed", title: "Request Failed", detail, status },
    status, statusText: "Request Failed", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  mockUpdateProperty.mockResolvedValue({ propertyId: OPENED.propertyId, userId: OPENED.userId, name: "저장한 이름" });
});
afterEach(() => client.clear());

test("창을 연 뒤 주소가 바뀌었으면 이름만 고쳐도 저장하지 않고 최신 주소를 보여 주며 다시 저장할 때 주소는 보내지 않는다", async () => {
  mockFetchUserProperties.mockResolvedValue({ properties: [{ ...SERVER, address: "서울시 최신 주소" }] });
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "이름만 고침" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await within(dialog).findByText("건물 정보가 바뀌어 저장하지 않았습니다.")).toBeInTheDocument();
  expect(mockFetchUserProperties).toHaveBeenCalledWith(OPENED.userId);
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(within(dialog).getByLabelText("건물명")).toHaveValue("이름만 고침");
  expect(within(dialog).getByLabelText("주소")).toHaveValue("서울시 최신 주소");
  expect(within(dialog).getByText("서울시 최신 주소")).toBeInTheDocument();
  expect(client.getQueryState(propertyKeys.user(OPENED.userId))?.isInvalidated).toBe(true);
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(mockUpdateProperty).toHaveBeenCalledWith(OPENED.propertyId, { name: "이름만 고침", address: null }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

test("주소만 고쳐도 창을 연 뒤 바뀐 건물명을 이전 이름으로 되돌리지 않는다", async () => {
  mockFetchUserProperties.mockResolvedValue({ properties: [{ ...SERVER, name: "바뀐 이름" }] });
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("주소"), { target: { value: "서울시 고친 주소" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await within(dialog).findByText("건물 정보가 바뀌어 저장하지 않았습니다.")).toBeInTheDocument();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(within(dialog).getByLabelText("건물명")).toHaveValue("바뀐 이름");
  expect(within(dialog).getByLabelText("주소")).toHaveValue("서울시 고친 주소");

  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(mockUpdateProperty).toHaveBeenCalledWith(OPENED.propertyId, { name: "바뀐 이름", address: "서울시 고친 주소" }));
});

test.each([
  ["조회에 실패하면", () => mockFetchUserProperties.mockRejectedValue(problem(500, "서버 내부에 오류가 발생했습니다.")),
    "건물 정보를 확인하지 못해 저장하지 않았습니다.", "서버 내부에 오류가 발생했습니다."],
  ["건물이 없어졌으면", () => mockFetchUserProperties.mockResolvedValue({ properties: [] }),
    "건물을 찾을 수 없어 저장하지 않았습니다.", "삭제된 건물일 수 있으니 목록을 다시 확인해 주세요."],
] as const)("저장 직전에 다시 읽은 건물 정보를 %s 저장하지 않고 창을 닫지 않는다", async (_label, arrange, title, description) => {
  arrange();
  const dialog = openModal();
  fireEvent.change(within(dialog).getByLabelText("건물명"), { target: { value: "새 이름" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await screen.findByText(title)).toBeInTheDocument();
  expect(screen.getByText(description)).toBeInTheDocument();
  expect(mockUpdateProperty).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(within(dialog).getByLabelText("건물명")).toHaveValue("새 이름");
});
