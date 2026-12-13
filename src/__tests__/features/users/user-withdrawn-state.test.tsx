import "@/test-utils/antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, ConfigProvider } from "antd";

import { useAdminViewport } from "@/components/useAdminViewport";
import { UserTable } from "@/features/users/components/UserTable";
import type { UserSummary } from "@/features/users/types";

const mockPush = jest.fn();
const mockDelete = jest.fn();
jest.mock("@/components/useAdminViewport", () => ({ useAdminViewport: jest.fn(() => "wide") }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/features/users/hooks", () => ({ useDeleteUser: () => ({ mutateAsync: mockDelete, isPending: false }) }));
const viewport = jest.mocked(useAdminViewport);

const active: UserSummary = {
  userId: 12, email: "active@example.test", phone: "010-1234-5678", provider: "KAKAO",
  role: "USER", status: "ONBOARDED", createdAt: "2026-09-01T09:00:00", deletedAt: null, fcmPlatforms: ["ANDROID", "IOS"],
};
const withdrawn: UserSummary = {
  ...active, userId: 13, email: "withdrawn@example.test", deletedAt: "2026-10-05T15:42:09", fcmPlatforms: [], devicePlatform: "IOS", pushEnabled: null,
};
const legacy: UserSummary = {
  userId: 14, email: "legacy@example.test", phone: null, provider: "APPLE", role: "USER", status: "DRAFT", createdAt: "2026-09-02T09:00:00",
};

function wrapper({ children }: { children: React.ReactNode }) {
  return <ConfigProvider theme={{ token: { motion: false } }}><App>{children}</App></ConfigProvider>;
}
beforeEach(() => jest.clearAllMocks());

test.each(["wide", "compact", "mobile"] as const)("%s 목록은 탈퇴와 가입 진행을 구분하고 탈퇴 계정에는 읽기 전용 상세만 제공한다", async (mode) => {
  viewport.mockReturnValue(mode);
  const returnPath = "/users?keyword=example&page=2";
  render(<UserTable data={[active, withdrawn, legacy]} loading={false} page={2} pageSize={20} total={23}
    filters={{}} onFilterChange={jest.fn()} onPageChange={jest.fn()} returnPath={returnPath} />, { wrapper });
  const record = (user: UserSummary) => mode === "mobile"
    ? screen.getByRole("article", { name: `유저 #${user.userId} ${user.email}` })
    : screen.getByRole("row", { name: new RegExp(user.email.replaceAll(".", "\\.")) });
  const retired = record(withdrawn);
  // 탈퇴 계정만 점선 프레임과 빨간 왼쪽 띠로 둘러 목록에서 바로 구분한다.
  expect(retired).toHaveClass("admin-withdrawn");
  expect(record(active)).not.toHaveClass("admin-withdrawn");
  expect(record(legacy)).not.toHaveClass("admin-withdrawn");
  expect(within(retired).queryByText("온보딩 완료")).not.toBeInTheDocument();
  expect(within(retired).getByText("2026년 10월 5일")).toBeVisible();
  if (mode !== "mobile") expect(within(retired).getByText("탈퇴일:")).toBeVisible();
  // 카드는 칸을 두 열에 순서대로 채우므로 탈퇴일은 가입일 칸 안에 이어 붙여 가입일 바로 아래에 둔다.
  if (mode === "mobile") expect(within(within(retired).getByText("가입일", { exact: true }).parentElement!).getByText("탈퇴일", { exact: true })).toBeVisible();
  expect(within(retired).getAllByRole("button")).toHaveLength(1);
  expect(within(retired).getByRole("button", { name: "상세" })).toBeVisible();
  expect(within(retired).queryByRole("link")).not.toBeInTheDocument();
  // 알림 칸은 권한 대신 상태 칸과 같은 탈퇴 칩을 보여주고, 기기 OS는 탈퇴 시점의 마지막 값을 그대로 보여준다.
  expect(within(retired).getAllByText("탈퇴", { exact: true })).toHaveLength(2);
  expect(within(retired).getByText("iOS", { exact: true })).toBeVisible();
  expect(within(retired).queryByText("미확인", { exact: true })).not.toBeInTheDocument();
  fireEvent.click(retired);
  fireEvent.keyDown(retired, { key: "Enter" });
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockDelete).not.toHaveBeenCalled();
  fireEvent.click(within(retired).getByRole("button", { name: "상세" }));
  expect(mockPush).toHaveBeenCalledWith(`/users/13?returnTo=${encodeURIComponent(returnPath)}`);
  expect(within(retired).queryByRole("button", { name: /더보기/ })).not.toBeInTheDocument();

  const current = record(active);
  expect(within(current).getByText("온보딩 완료")).toBeVisible();
  expect(within(current).queryByText(/^탈퇴일/)).not.toBeInTheDocument();
  expect(within(current).queryByText("탈퇴", { exact: true })).not.toBeInTheDocument();
  expect(within(record(legacy)).getByText("생성중")).toBeVisible();
  expect(within(record(legacy)).getByRole("button", { name: "상세" })).toBeVisible();
  fireEvent.click(within(current).getByRole("button", { name: "상세" }));
  expect(mockPush).toHaveBeenCalledWith(`/users/12?returnTo=${encodeURIComponent(returnPath)}`);
  fireEvent.click(within(current).getByRole("button", { name: "유저 #12 더보기" }));
  const payments = new URL((await screen.findByRole("link", { name: "납부 내역" })).getAttribute("href")!, "https://landy.internal");
  expect(payments.pathname).toBe("/payments");
  expect(payments.searchParams.get("userId")).toBe("12");
  expect(payments.searchParams.get("returnTo")).toBe(returnPath);
  expect(screen.getByRole("link", { name: "알림 내역" })).toHaveAttribute("href", expect.stringContaining("userId=12"));
  await waitFor(() => expect(screen.getByRole("menuitem", { name: "사용자 삭제" })).toBeVisible());
  expect(mockDelete).not.toHaveBeenCalled();
});

test.each(["wide", "compact", "mobile"] as const)("%s 탈퇴한 관리자 계정은 관리자 칩 대신 탈퇴 칩으로 보여준다", (mode) => {
  viewport.mockReturnValue(mode);
  const retiredAdmin: UserSummary = { ...withdrawn, userId: 15, email: "retired.admin@example.test", role: "ADMIN" };
  render(<UserTable data={[retiredAdmin]} loading={false} page={1} pageSize={20} total={1}
    filters={{}} onFilterChange={jest.fn()} onPageChange={jest.fn()} />, { wrapper });
  const record = mode === "mobile"
    ? screen.getByRole("article", { name: "유저 #15 retired.admin@example.test" })
    : screen.getByRole("row", { name: /retired\.admin@example\.test/ });
  expect(within(record).queryByText("관리자", { exact: true })).not.toBeInTheDocument();
  expect(within(record).getAllByText("탈퇴", { exact: true })).toHaveLength(2);
  expect(record).toHaveClass("admin-withdrawn");
});

test("기기 보고 기록 없이 탈퇴한 계정의 기기 OS는 미확인으로 둔다", () => {
  viewport.mockReturnValue("wide");
  const unreported: UserSummary = { ...withdrawn, userId: 16, email: "unreported@example.test", devicePlatform: undefined, fcmPlatforms: [] };
  render(<UserTable data={[unreported]} loading={false} page={1} pageSize={20} total={1}
    filters={{}} onFilterChange={jest.fn()} onPageChange={jest.fn()} />, { wrapper });
  const row = screen.getByRole("row", { name: /unreported@example\.test/ });
  expect(within(row).getByText("미확인", { exact: true })).toBeVisible();
  expect(within(row).getAllByText("탈퇴", { exact: true })).toHaveLength(2);
});
