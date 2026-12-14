import "@/test-utils/antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App, ConfigProvider } from "antd";

import { UserDetailCard } from "@/features/users/components/UserDetailCard";
import type { UserDetail } from "@/features/users/types";

const mockUpdateNotify = jest.fn();

jest.mock("@/features/users/hooks", () => ({
  useUpdateUserRole: () => ({ mutate: jest.fn(), isPending: false }),
  useUpdateUserNotifySettings: () => ({ mutate: mockUpdateNotify, isPending: false }),
  useUpdateUserAlimtalkEnabled: () => ({ mutate: jest.fn(), isPending: false }),
  useDeleteUser: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

const user: UserDetail = {
  userId: 12,
  provider: "KAKAO",
  role: "USER",
  status: "ONBOARDED",
  notifyDue: true,
  notifyOverdue: false,
  notifyContractExpiry: true,
  notifyContractStart: false,
  alimtalkEnabled: true,
  email: "landy@example.com",
  phone: "010-1234-5678",
  createdAt: "2026-06-01T10:22:31",
  updatedAt: "2026-06-20T08:00:00",
};

beforeEach(() => {
  mockUpdateNotify.mockReset();
});

test.each([
  ["납부일 알림", "notifyDue", false, "납부일 알림을 껐습니다."],
  ["연체 알림", "notifyOverdue", true, "연체 알림을 켰습니다."],
  ["계약 만료 알림", "notifyContractExpiry", false, "계약 만료 알림을 껐습니다."],
  ["계약 시작 알림", "notifyContractStart", true, "계약 시작 알림을 켰습니다."],
] as const)("%s 스위치는 그 설정만 바꿔 보낸다", async (label, field, nextEnabled, feedback) => {
  mockUpdateNotify.mockImplementation((_settings: unknown, options: { onSuccess: () => void }) => options.onSuccess());
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><UserDetailCard user={user} /></App></ConfigProvider>);
  const toggle = screen.getByRole("switch", { name: label });
  expect(toggle).toHaveAttribute("aria-checked", String(user[field]));
  fireEvent.click(toggle);
  await waitFor(() => expect(mockUpdateNotify).toHaveBeenCalledTimes(1));
  expect(mockUpdateNotify).toHaveBeenCalledWith({ [field]: nextEnabled }, {
    onSuccess: expect.any(Function), onError: expect.any(Function),
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(feedback);
});

test("탈퇴 계정의 보관 설정에도 계약 만료·시작 알림을 표시한다", () => {
  render(<ConfigProvider theme={{ token: { motion: false } }}><App>
    <UserDetailCard user={{ ...user, deletedAt: "2026-10-05T15:42:09" }} />
  </App></ConfigProvider>);
  const expiry = screen.getByText("계약 만료 알림", { selector: "dt" });
  const start = screen.getByText("계약 시작 알림", { selector: "dt" });
  expect(expiry.nextElementSibling).toHaveTextContent("활성");
  expect(start.nextElementSibling).toHaveTextContent("비활성");
});
