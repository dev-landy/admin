import "@/test-utils/antd";
import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, ConfigProvider } from "antd";
import { AxiosError, AxiosHeaders } from "axios";

import { SessionRecordsProvider } from "@/components/SessionRecords";
import { FcmTestSendModal } from "@/features/users/components/FcmTestSendModal";
import { ImpersonationModal } from "@/features/users/components/ImpersonationModal";

const mockSend = jest.fn();
const mockIssue = jest.fn();
let mockPending = false;
const onClose = jest.fn();
jest.mock("@/features/fcm/hooks", () => ({
  useSendToToken: () => ({ mutateAsync: mockSend, isPending: mockPending }), useIsSendingToToken: () => mockPending,
}));
jest.mock("@/features/users/hooks", () => ({ useIssueImpersonationTokens: () => ({ mutate: mockIssue, isPending: mockPending }) }));

// 보낸 순서대로 응답을 정한다.
let sends: { resolve: (result: { messageId: string }) => void; reject: (error: unknown) => void }[] = [];
beforeEach(() => {
  jest.clearAllMocks();
  mockPending = false;
  sends = [];
  mockSend.mockImplementation(() => new Promise((resolve, reject) => { sends.push({ resolve, reject }); }));
});

function TestApp({ children }: { children: ReactNode }) {
  // jsdom은 CSS motion 완료 이벤트를 발생시키지 않는다. 공개 테마 설정으로 모션만 끈다.
  return <ConfigProvider theme={{ token: { motion: false } }}><App><SessionRecordsProvider>{children}</SessionRecordsProvider></App></ConfigProvider>;
}

async function sendValidMessage() {
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "테스트 제목" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "테스트 내용" } });
  fireEvent.click(screen.getByRole("button", { name: "발송" }));
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
}

test("FCM 입력 검증 실패는 발송하지 않고 오류를 폼에 표시한다", async () => {
  render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  fireEvent.click(screen.getByRole("button", { name: "발송" }));
  expect(await screen.findByText("제목을 입력하세요.")).toBeInTheDocument();
  expect(screen.getByText("내용을 입력하세요.")).toBeInTheDocument();
  expect(mockSend).not.toHaveBeenCalled();
});

test("FCM 발송 도중 취소를 막고 늦은 완료는 다른 토큰 화면을 바꾸지 않고 보낸 토큰에 남긴다", async () => {
  const view = render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  await sendValidMessage();
  expect(mockSend).toHaveBeenCalledWith({ fcmTokenId: 3, expectedUserId: 77, title: "테스트 제목", body: "테스트 내용" });
  mockPending = true;
  view.rerender(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  expect(screen.getByRole("button", { name: "취소" })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  mockPending = false;
  view.rerender(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={4} onClose={onClose} /></TestApp>);
  expect(screen.getByLabelText("제목")).toHaveValue("");
  await act(async () => sends[0].resolve({ messageId: "late" }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toHaveTextContent("토큰 #4");
  expect(screen.queryByText("이전 발송을 완료했습니다.")).not.toBeInTheDocument();
  expect(screen.queryByText("테스트 발송 완료")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "발송" })).toBeInTheDocument();
  // 보낸 토큰의 창을 다시 열면 완료 안내를 보지 못한 발송이 이미 끝났다는 것을 알린다.
  view.rerender(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("이전 발송을 완료했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByText("messageId: late")).toBeInTheDocument();
  expect(within(dialog).getByText("같은 내용을 다시 보내면 인앱 알림과 푸시가 한 번 더 발송됩니다.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
});

test("FCM 토큰이 다른 유저의 기기가 되어 거절되면 이유를 알리고 창을 닫는다", async () => {
  const notFound = new AxiosError("not found", undefined, undefined, undefined, {
    data: { type: "/problems/fcm-token-not-found", title: "Not Found", status: 404, detail: "FCM 토큰을 찾을 수 없습니다." },
    status: 404, statusText: "Not Found", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  });
  render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  await sendValidMessage();
  await act(async () => sends[0].reject(notFound));
  expect(await screen.findByText("FCM 토큰을 찾을 수 없습니다.")).toBeInTheDocument();
  expect(screen.getByText("인앱 알림도 저장하지 않았습니다. 토큰 목록을 다시 불러오니 발송할 토큰을 다시 확인하세요.")).toBeInTheDocument();
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("응답을 잃은 FCM 발송은 인앱 알림이 저장됐을 수 있다는 안내를 창 안에 남기고 다시 발송으로 바꾼다", async () => {
  render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  await sendValidMessage();
  await act(async () => sends[0].reject(new Error("network")));
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByText("응답을 받지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByText("인앱 알림이 이미 저장됐을 수 있으니 알림 목록에서 확인한 뒤 다시 보내세요.")).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByLabelText("제목")).toHaveValue("테스트 제목");
  fireEvent.click(within(dialog).getByRole("button", { name: "다시 발송" }));
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(2));
});

test("응답을 잃은 FCM 발송 안내는 그 토큰에만 남고 다른 토큰을 열었다 돌아오거나 창을 닫았다 열어도 유지한다", async () => {
  const view = render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  await sendValidMessage();
  await act(async () => sends[0].reject(new Error("network")));
  expect(await screen.findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  view.rerender(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={4} onClose={onClose} /></TestApp>);
  expect(screen.queryByText("발송 결과를 확인하지 못했습니다.")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "발송" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  view.rerender(<TestApp><FcmTestSendModal open={false} userId={77} fcmTokenId={null} onClose={onClose} /></TestApp>);
  view.rerender(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
});

test("같은 토큰 ID라도 다른 유저의 발송 결과는 보이지 않는다", async () => {
  const view = render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  await sendValidMessage();
  await act(async () => sends[0].reject(new Error("network")));
  expect(await screen.findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  view.rerender(<TestApp><FcmTestSendModal open userId={78} fcmTokenId={3} onClose={onClose} /></TestApp>);
  expect(screen.queryByText("발송 결과를 확인하지 못했습니다.")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "발송" })).toBeInTheDocument();
  view.rerender(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  expect(await screen.findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
});

test("발송 중 다른 유저 화면으로 옮겨 창이 사라진 뒤 응답을 잃어도 돌아와 같은 토큰으로 다시 보내기 전에 안내한다", async () => {
  const view = render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  await sendValidMessage();
  // 유저 상세는 유저가 바뀌면 등록 기기 탭과 발송 창을 새로 만든다.
  view.rerender(<TestApp>{null}</TestApp>);
  await act(async () => sends[0].reject(new Error("network")));
  expect(screen.queryByText("테스트 발송 실패")).not.toBeInTheDocument();
  view.rerender(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByText("응답을 받지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
});

test("토큰 발급 결과는 요청한 사용자 세션에만 표시한다", async () => {
  const view = render(<TestApp><ImpersonationModal open userId={12} onClose={onClose} /></TestApp>);
  fireEvent.click(screen.getByRole("button", { name: "발급" }));
  fireEvent.click(screen.getByRole("button", { name: "발급" }));
  expect(mockIssue).toHaveBeenCalledTimes(1);
  mockPending = true;
  view.rerender(<TestApp><ImpersonationModal open userId={12} onClose={onClose} /></TestApp>);
  expect(screen.getByRole("button", { name: "닫기" })).toBeDisabled();
  mockPending = false;
  view.rerender(<TestApp><ImpersonationModal open userId={13} onClose={onClose} /></TestApp>);
  await act(async () => mockIssue.mock.calls[0][1].onSuccess({ accessToken: "old-access-token", refreshToken: "old-refresh-token" }));
  expect(screen.queryByText("old-access-token")).not.toBeInTheDocument();
  expect(screen.queryByText("old-refresh-token")).not.toBeInTheDocument();
});

test("FCM 테스트 발송 내용이 서버 컬럼 길이를 넘으면 발송하지 않는다", async () => {
  render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "테스트 제목" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "가".repeat(256) } });
  fireEvent.click(screen.getByRole("button", { name: "발송" }));
  expect(await screen.findByText("255자 이하로 입력하세요.")).toBeInTheDocument();
  expect(mockSend).not.toHaveBeenCalled();
});

test("푸시 발송만 실패하면 인앱 알림이 이미 저장돼 재발송 시 중복된다는 안내를 창 안에 남기고 초안을 유지한다", async () => {
  const fcmFailed = new AxiosError("server error", undefined, undefined, undefined, {
    data: { type: "/problems/fcm-failed", title: "Internal Server Error", status: 500, detail: "FCM 메시지 발송에 실패했습니다." },
    status: 500, statusText: "Internal Server Error", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  });
  render(<TestApp><FcmTestSendModal open userId={77} fcmTokenId={3} onClose={onClose} /></TestApp>);
  await sendValidMessage();
  await act(async () => sends[0].reject(fcmFailed));
  // 몇 초 뒤 사라지는 알림이 아니라 다시 보내기 전까지 창 안에 남는 안내다.
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("푸시를 보내지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByText("FCM 메시지 발송에 실패했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByText("인앱 알림은 이미 저장됐으므로 다시 보내면 같은 인앱 알림이 하나 더 저장됩니다.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
  expect(screen.queryByText("Internal Server Error")).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByLabelText("제목")).toHaveValue("테스트 제목");
});
