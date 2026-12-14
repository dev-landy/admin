import "@/test-utils/antd";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { Grid } from "antd";

const mockPush = jest.fn();
const mockPrefetch = jest.fn();
jest.mock("next/navigation", () => ({
  usePathname: () => "/users",
  useRouter: () => ({ push: mockPush, replace: jest.fn(), prefetch: mockPrefetch }),
}));

let mockAuthenticated = true;
jest.mock("@/features/auth/guard", () => ({
  AuthGuard: ({ children }: { children: ReactNode }) => mockAuthenticated ? children : null,
}));

const mockLogout = jest.fn();
let mockIsLoggingOut = false;
jest.mock("@/features/auth/context", () => ({
  useAuth: () => ({ isAuthenticated: true, isLoading: false, isLoggingOut: mockIsLoggingOut, logout: mockLogout }),
}));

let mockViewport: "mobile" | "compact" | "wide" = "wide";

import AdminLayout from "@/app/(admin)/layout";
import { appEnvMeta } from "@/config/app-env";
import { useUnsavedChanges } from "@/components/NavigationGuard";
import { useSessionRecords } from "@/components/SessionRecords";

function GuardedContent({ dirty }: { dirty: boolean }) {
  useUnsavedChanges(dirty);
  return <div>본문 영역</div>;
}

async function renderLayout(dirty = false) {
  // 메뉴가 key 등록을 Promise로 배치하므로 실제 초기화가 끝난 뒤 상호작용한다.
  await act(async () => {
    render(
      <AdminLayout>
        <GuardedContent dirty={dirty} />
      </AdminLayout>,
    );
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Grid, "useBreakpoint").mockImplementation(() => ({ xl: mockViewport === "wide" }));
  mockIsLoggingOut = false;
  mockAuthenticated = true;
  jest.spyOn(window, "confirm").mockReturnValue(false);
  mockLogout.mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

test("작성 중 데스크톱 사이드바 이동은 취소하거나 확인 후 이동할 수 있다", async () => {
  mockViewport = "wide";
  await renderLayout(true);
  expect(screen.getByText(appEnvMeta.description)).toBeInTheDocument();
  fireEvent.click(screen.getByText("건물 관리"));
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(mockPush).not.toHaveBeenCalled();
  jest.mocked(window.confirm).mockReturnValue(true);
  fireEvent.click(screen.getByText("건물 관리"));
  expect(mockPush).toHaveBeenCalledWith("/properties");
});

test("메뉴는 처음에 미리 내려받지 않고 hover 또는 키보드 focus 대상만 한 번 준비한다", async () => {
  mockViewport = "wide";
  await renderLayout();
  expect(mockPrefetch).not.toHaveBeenCalled();
  const properties = screen.getByRole("menuitem", { name: /건물 관리/ });
  fireEvent.mouseEnter(properties);
  fireEvent.focus(properties);
  expect(mockPrefetch).toHaveBeenCalledTimes(1);
  expect(mockPrefetch).toHaveBeenCalledWith("/properties", expect.objectContaining({ onInvalidate: expect.any(Function) }));
  fireEvent.focus(screen.getByRole("menuitem", { name: /임차인 관리/ }));
  expect(mockPrefetch).toHaveBeenCalledTimes(2);
  fireEvent.mouseEnter(screen.getByRole("menuitem", { name: /유저 관리/ }));
  expect(mockPrefetch).toHaveBeenCalledTimes(2);
});

test("작성 중 모바일 메뉴 이동을 취소하면 드로어와 현재 화면을 유지한다", async () => {
  mockViewport = "mobile";
  await renderLayout(true);
  fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
  expect(await screen.findByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  fireEvent.click(await screen.findByText("납부 목록"));
  expect(mockPush).not.toHaveBeenCalled();
  expect(document.querySelector(".ant-drawer-open")).toBeInTheDocument();
  jest.mocked(window.confirm).mockReturnValue(true);
  fireEvent.click(screen.getByText("납부 목록"));
  expect(mockPush).toHaveBeenCalledWith("/payments");
  await waitFor(() => expect(document.querySelector(".ant-drawer-open")).not.toBeInTheDocument());
});

test("펼친 모바일 화면에서도 메뉴 레일 없이 헤더 메뉴로 이동한다", async () => {
  mockViewport = "compact";
  await renderLayout();
  expect(document.querySelector(".admin-sidebar")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
  fireEvent.click(await screen.findByText("계약서 관리"));
  expect(mockPush).toHaveBeenCalledWith("/contract-documents");
  await waitFor(() => expect(document.querySelector(".ant-drawer-open")).not.toBeInTheDocument());
});

test("데스크톱의 로그아웃 동작을 인증 provider에 전달한다", async () => {
  mockViewport = "wide";
  await renderLayout();
  fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
  expect(mockLogout).toHaveBeenCalledTimes(1);
});

test("로그아웃 요청 중에는 표시된 버튼이 잠기고 재요청하지 않는다", async () => {
  mockViewport = "wide";
  mockIsLoggingOut = true;
  await renderLayout();
  const logout = screen.getByRole("button", { name: "로그아웃" });
  expect(logout).toBeDisabled();
  fireEvent.click(logout);
  expect(mockLogout).not.toHaveBeenCalled();
});

test("드로어에서 로그아웃을 누르면 로그아웃되고 드로어가 닫힌다", async () => {
  mockViewport = "mobile";

  await renderLayout();
  fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
  fireEvent.click(await screen.findByRole("button", { name: "로그아웃" }));

  expect(mockLogout).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    expect(document.querySelector(".ant-drawer-open")).not.toBeInTheDocument();
  });
});

test("메뉴 그룹은 서비스·알림·시스템 관리 화면을 순서대로 묶는다", async () => {
  mockViewport = "wide";
  await renderLayout();
  // 그룹은 메뉴 목록을 위치로 나누므로 항목을 빼거나 더하면 경계가 함께 맞아야 한다.
  const items = (group: string) => Array.from(
    screen.getByText(group).closest("li")!.querySelectorAll('[role="menuitem"]'),
    (item) => item.textContent,
  );
  expect(items("서비스 관리")).toEqual(["유저 관리", "건물 관리", "임차인 관리", "계약서 관리", "납부 목록", "납부 중복"]);
  expect(items("알림 관리")).toEqual(["인앱 알림", "알림 Outbox", "FCM 테스트", "알림톡"]);
  expect(items("시스템 관리")).toEqual(["릴리즈 정책", "배치 설정", "배치 실행 이력"]);
});

function RecordingPage() {
  const records = useSessionRecords();
  return <button onClick={() => records.set("page-record", "남긴 기록")}>{String(records.get("page-record") ?? "기록 없음")}</button>;
}

test("화면 사이에 남긴 기록은 다른 화면에 갔다 와도 유지하고 로그아웃하면 버린다", async () => {
  let view!: ReturnType<typeof render>;
  await act(async () => { view = render(<AdminLayout><RecordingPage /></AdminLayout>); });
  fireEvent.click(screen.getByRole("button", { name: "기록 없음" }));
  expect(screen.getByRole("button", { name: "남긴 기록" })).toBeInTheDocument();
  view.rerender(<AdminLayout><GuardedContent dirty={false} /></AdminLayout>);
  view.rerender(<AdminLayout><RecordingPage /></AdminLayout>);
  expect(screen.getByRole("button", { name: "남긴 기록" })).toBeInTheDocument();
  mockAuthenticated = false;
  view.rerender(<AdminLayout><RecordingPage /></AdminLayout>);
  mockAuthenticated = true;
  await act(async () => { view.rerender(<AdminLayout><RecordingPage /></AdminLayout>); });
  expect(screen.getByRole("button", { name: "기록 없음" })).toBeInTheDocument();
});
