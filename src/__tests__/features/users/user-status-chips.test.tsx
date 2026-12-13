import "@/test-utils/antd";
import { render, screen, within } from "@testing-library/react";
import { App, ConfigProvider } from "antd";

import { useAdminViewport } from "@/components/useAdminViewport";
import { UserDevicePlatforms, UserPushStatus, UserSignupProvider } from "@/features/users/components/UserStatusChips";
import { UserTable } from "@/features/users/components/UserTable";
import type { UserSummary } from "@/features/users/types";

jest.mock("@/components/useAdminViewport", () => ({ useAdminViewport: jest.fn(() => "wide") }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/features/users/hooks", () => ({ useDeleteUser: () => ({ mutateAsync: jest.fn(), isPending: false }) }));

const mockViewport = jest.mocked(useAdminViewport);
const user: UserSummary = {
  userId: 12, email: "landy@example.com", phone: "010-1234-5678", provider: "KAKAO",
  role: "USER", status: "ONBOARDED", createdAt: "2026-10-05T09:00:00",
};

function wrapper({ children }: { children: React.ReactNode }) {
  return <ConfigProvider theme={{ token: { motion: false } }}><App>{children}</App></ConfigProvider>;
}

test.each([
  [undefined, undefined, "미확인"],
  [null, null, "미확인"],
  [null, [], "미확인"],
  [null, ["ANDROID", "ANDROID"], "Android"],
  [null, ["IOS", "UNKNOWN", null], "iOS"],
  [null, ["IOS", "ANDROID", "IOS"], "Both"],
  ["ANDROID", ["IOS"], "Android"],
  ["IOS", [], "iOS"],
  ["BOTH", null, "Both"],
  ["WEB", ["WEB", null], "미확인"],
] as const)("보고된 기기 %p와 FCM %p는 하나의 OS 칩 %p로 표시한다", (devicePlatform, fcmPlatforms, expected) => {
  render(<UserDevicePlatforms devicePlatform={devicePlatform} fcmPlatforms={fcmPlatforms} />);
  for (const label of ["Android", "iOS", "Both", "미확인"] as const) {
    expect(screen.queryAllByText(label, { exact: true })).toHaveLength(label === expected ? 1 : 0);
  }
  expect(screen.getByText(expected, { exact: true })).toBeVisible();
});

test.each([
  [true, "On"],
  [false, "Off"],
  [null, "미확인"],
  [undefined, "미확인"],
] as const)("알림 허용 %p는 %p 칩으로 표시한다", (pushEnabled, expected) => {
  render(<UserPushStatus pushEnabled={pushEnabled} showLabel />);
  expect(screen.getByText("알림:")).toBeVisible();
  expect(screen.getByText(expected, { exact: true })).toBeVisible();
});

test.each([
  ["KAKAO", "카카오"],
  ["GOOGLE", "구글"],
  ["APPLE", "애플"],
] as const)("가입 경로 %p는 로고를 붙인 %p 칩으로 표시한다", (provider, expected) => {
  render(<UserSignupProvider provider={provider} showLabel />);
  expect(screen.getByText("가입 경로:")).toBeVisible();
  const chip = screen.getByText(expected, { exact: true });
  expect(chip).toBeVisible();
  expect(chip.querySelector("svg")).not.toBeNull();
  // 로고는 장식이라 읽기 이름에 섞이지 않고 서비스 이름만 읽힌다.
  expect(chip).toHaveTextContent(new RegExp(`^${expected}$`));
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
});

test.each(["mobile", "compact", "wide"] as const)("%s 유저 조회에서 OS와 가입일을 펼침 없이 항상 읽고 로그인 제공자에서 OS를 추론하지 않는다", (viewport) => {
  mockViewport.mockReturnValue(viewport);
  const registeredUser: UserSummary = { ...user, fcmPlatforms: ["IOS", "ANDROID", "ANDROID"], pushEnabled: true };
  const noDeviceUser: UserSummary = { ...user, userId: 13, email: "apple@example.com", provider: "APPLE", fcmPlatforms: [] };
  const legacyUser: UserSummary = { ...user, userId: 14, email: "legacy@example.com", provider: "GOOGLE" };
  render(<UserTable data={[registeredUser, noDeviceUser, legacyUser]} loading={false} page={1} pageSize={20} total={3}
    filters={{}} onFilterChange={jest.fn()} onPageChange={jest.fn()} />, { wrapper });

  for (const [entry, osLabels] of [[registeredUser, ["Both", "On"]], [noDeviceUser, ["미확인"]], [legacyUser, ["미확인"]]] as const) {
    const record = viewport === "mobile"
      ? screen.getByRole("article", { name: `유저 #${entry.userId} ${entry.email}` })
      : screen.getByRole("row", { name: new RegExp(entry.email.replaceAll(".", "\\.")) });
    for (const label of osLabels) {
      const matches = within(record).getAllByText(label, { exact: true });
      // 보고 전 사용자는 OS와 알림이 모두 미확인이다.
      expect(matches).toHaveLength(label === "미확인" ? 2 : 1);
      expect(matches[0]).toBeVisible();
    }
    if (viewport === "compact") {
      expect(within(record).getByText("기기 OS:")).toBeVisible();
      expect(within(record).getByText("알림:")).toBeVisible();
    }
    if (viewport === "mobile") expect(within(record).getByText("기기 OS")).toBeVisible();
    expect(within(record).getByText(viewport === "mobile" ? "가입일" : "가입일:", { exact: true })).toBeVisible();
    expect(within(record).getByText("2026년 10월 5일")).toBeVisible();
    expect(within(record).queryByRole("button", { name: /펼치기|Expand/ })).not.toBeInTheDocument();
    expect(within(record).queryByText("추가 정보")).not.toBeInTheDocument();
  }
  if (viewport === "wide") {
    expect(screen.getByRole("columnheader", { name: "기기 OS" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "알림" })).toBeVisible();
  }
});
