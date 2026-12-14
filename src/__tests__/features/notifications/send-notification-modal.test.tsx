import "@/test-utils/antd";
import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, ConfigProvider } from "antd";
import { AxiosError, AxiosHeaders } from "axios";

import { SessionRecordsProvider } from "@/components/SessionRecords";
import { SendNotificationModal } from "@/features/notifications/components/SendNotificationModal";
import type { SendCustomNotificationResponse } from "@/features/notifications/types";

const mockSend = jest.fn();
const onClose = jest.fn();
let mockPending = false;
// 화면을 떠나기 전에 보낸 발송이 아직 응답을 기다리는 중이다.
let mockPendingElsewhere = false;

jest.mock("@/features/notifications/hooks", () => ({
  useSendCustomNotification: () => ({ mutateAsync: mockSend, isPending: mockPending }),
  useIsSendingCustomNotification: () => mockPending || mockPendingElsewhere,
}));

const RESULT: SendCustomNotificationResponse = {
  notificationId: 101,
  sent: 0,
  failed: 0,
  skipped: 0,
  alreadyClaimed: 0,
};

// 발송 결과를 정해두고 폼을 채워 발송까지 진행한다.
async function send(result: SendCustomNotificationResponse) {
  mockSend.mockResolvedValue(result);
  renderModal();
  fillAndSend();
  await waitFor(() => expect(mockSend).toHaveBeenCalled());
}

function fillAndSend(userId = "12") {
  fireEvent.change(screen.getByLabelText("유저 ID"), { target: { value: userId } });
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "점검 안내" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "오후 2시 점검" } });
  fireEvent.click(screen.getByRole("button", { name: "발송" }));
}

beforeEach(() => {
  mockSend.mockReset();
  onClose.mockReset();
  mockPending = false;
  mockPendingElsewhere = false;
});

let rerenderPage: (modal: ReactNode) => void;
// 발송 창이 닫히거나 화면을 옮겨도 로그인한 동안 남는 기록은 관리자 영역이 제공한다.
function adminPage(modal: ReactNode) {
  return <ConfigProvider theme={{ token: { motion: false } }}><App><SessionRecordsProvider>{modal}</SessionRecordsProvider></App></ConfigProvider>;
}
function renderModal() {
  const view = render(adminPage(<SendNotificationModal open onClose={onClose} />));
  rerenderPage = (modal) => view.rerender(adminPage(modal));
}

test("발송된 건이 있으면 전송·실패·건너뜀 건수를 그대로 알린다", async () => {
  await send({ ...RESULT, sent: 2, failed: 1, skipped: 3 });

  expect(mockSend).toHaveBeenCalledWith({ userId: 12, title: "점검 안내", body: "오후 2시 점검" });
  expect(await screen.findByText("알림 발송 완료")).toBeInTheDocument();
  expect(screen.getByText("알림 ID 101 — 전송 2 / 실패 1 / 건너뜀 3")).toBeInTheDocument();
  expect(screen.queryByText(/다른 발송 경로/)).not.toBeInTheDocument();
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

test.each([
  ["보류 건수를 보내지 않는 이전 서버", RESULT],
  ["보류 0건", { ...RESULT, deferred: 0 }],
])("%s에서 모두 0건이고 선점된 건도 없으면 발송 대상이 없었다고 알린다", async (_, result) => {
  await send(result);

  expect(await screen.findByText("발송 대상이 없습니다")).toBeInTheDocument();
  expect(
    screen.getByText("활성 FCM 토큰이 없어 발송할 대상이 없습니다. 전송된 푸시가 없습니다."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/다른 발송 경로/)).not.toBeInTheDocument();
  expect(screen.queryByText("푸시 발송을 보류했습니다")).not.toBeInTheDocument();
});

test("복구 모드로 푸시를 보류했으면 대상 없음 대신 보류 건수와 재발송 중복을 알린다", async () => {
  await send({ ...RESULT, deferred: 2 });

  expect(await screen.findByText("푸시 발송을 보류했습니다")).toBeInTheDocument();
  expect(screen.getByText("알림 ID 101")).toBeInTheDocument();
  expect(
    screen.getByText("복구 모드라 푸시 2건을 보내지 않고 대기열에 남겼습니다. 복구 모드를 해제한 뒤 첫 발송 때 그때 활성인 기기로 보냅니다."),
  ).toBeInTheDocument();
  expect(screen.getByText("같은 알림을 다시 발송하면 인앱 알림이 하나 더 저장되고 푸시도 중복될 수 있습니다.")).toBeInTheDocument();
  // 전송·실패·건너뜀이 모두 0이지만 대상이 없었던 것이 아니다.
  expect(screen.queryByText("발송 대상이 없습니다")).not.toBeInTheDocument();
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

test("다른 발송 경로가 먼저 가져간 건이 있으면 재발송하지 말라고 알린다", async () => {
  await send({ ...RESULT, alreadyClaimed: 2 });

  expect(await screen.findByText("다른 경로에서 처리한 발송이 있습니다")).toBeInTheDocument();
  expect(screen.getByText(/다른 발송 경로가 2건을 먼저 가져가 보내는 중이거나 이미 처리했습니다/)).toBeInTheDocument();
  expect(screen.getByText(/발송 누락을 뜻하지 않으며/)).toBeInTheDocument();
  expect(screen.getByText(/다시 발송하면 인앱 알림이 하나 더 저장되고 푸시도 중복될 수 있습니다/)).toBeInTheDocument();
  // 대상이 없어 못 보낸 경우와 같은 0/0/0이지만, 그 문구가 나오면 안 된다.
  expect(screen.queryByText("발송 대상이 없습니다")).not.toBeInTheDocument();
});

test("일부는 발송되고 일부를 다른 발송 경로가 가져갔으면 경고와 함께 건수도 알린다", async () => {
  await send({ ...RESULT, sent: 1, skipped: 1, alreadyClaimed: 3 });

  expect(await screen.findByText("다른 경로에서 처리한 발송이 있습니다")).toBeInTheDocument();
  expect(screen.getByText("이번 요청이 처리한 건: 전송 1 / 실패 0 / 건너뜀 1")).toBeInTheDocument();
  expect(screen.queryByText("알림 발송 완료")).not.toBeInTheDocument();
});

test("보낼 기기를 모두 건너뛰었으면 전송된 푸시가 없다고 알리고 성공 안내를 표시하지 않는다", async () => {
  await send({ ...RESULT, skipped: 2 });
  expect(await screen.findByText("전송된 푸시가 없습니다")).toBeInTheDocument();
  expect(screen.getByText("알림 ID 101 — 전송 0 / 실패 0 / 건너뜀 2")).toBeInTheDocument();
  expect(screen.queryByText("알림 발송 완료")).not.toBeInTheDocument();
});

test("모든 푸시가 실패하면 실패 건수를 알리고 성공 안내를 표시하지 않는다", async () => {
  await send({ ...RESULT, failed: 2 });
  expect(await screen.findByText("푸시 발송에 실패했습니다")).toBeInTheDocument();
  expect(screen.getByText("알림 ID 101 — 전송 0 / 실패 2 / 건너뜀 0")).toBeInTheDocument();
  expect(screen.queryByText("알림 발송 완료")).not.toBeInTheDocument();
});

test("발송 중에는 입력·재발송·취소와 Escape 닫기를 막는다", () => {
  mockPending = true;
  renderModal();
  const dialog = screen.getByRole("dialog");
  for (const label of ["유저 ID", "제목", "내용"]) expect(screen.getByLabelText(label)).toBeDisabled();
  expect(screen.getByRole("button", { name: "취소" })).toBeDisabled();
  expect(screen.getByRole("button", { name: /발송$/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
});

test("화면을 떠나기 전에 보낸 발송이 응답을 기다리는 동안에는 새로 연 창에서 보내지 않고 창은 닫을 수 있다", async () => {
  mockPendingElsewhere = true;
  renderModal();
  expect(screen.getByText("이전 발송의 응답을 기다리는 중입니다. 결과를 받으면 보낼 수 있습니다.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("유저 ID"), { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "점검 안내" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "오후 2시 점검" } });
  expect(screen.getByRole("button", { name: /발송$/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /발송$/ }));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(mockSend).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

// 숫자 입력 컴포넌트는 쉼표·공백·기호를 지우거나 반올림해 다른 유저 ID를 만들 수 있다.
test.each(["0", "-1", "12.6", "12,6", "12 34", "12/3", "1e2", "12.9999999999999999", "12x"])(
  "유저 ID %s는 blur 뒤에도 다른 ID로 바꾸지 않고 발송 전에 거절한다",
  async (value) => {
    renderModal();
    const input = screen.getByLabelText("유저 ID");
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "점검 안내" } });
    fireEvent.change(screen.getByLabelText("내용"), { target: { value: "오후 2시 점검" } });
    fireEvent.click(screen.getByRole("button", { name: "발송" }));

    expect(await screen.findByText("1 이상의 정수 ID를 입력하세요.")).toBeInTheDocument();
    expect(input).toHaveValue(value);
    expect(mockSend).not.toHaveBeenCalled();
  },
);

test("정밀도를 잃는 큰 유저 ID는 가까운 ID로 발송하지 않고 거절한다", async () => {
  renderModal();
  const input = screen.getByLabelText("유저 ID");
  fireEvent.change(input, { target: { value: "9007199254740993" } });
  fireEvent.blur(input);
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "점검 안내" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "오후 2시 점검" } });
  fireEvent.click(screen.getByRole("button", { name: "발송" }));

  expect(await screen.findByText("1 이상의 정수 ID를 입력하세요.")).toBeInTheDocument();
  expect(mockSend).not.toHaveBeenCalled();
});

test("제목과 내용은 서버 컬럼처럼 255자까지 받고 이모지도 한 글자로 센다", async () => {
  renderModal();
  fireEvent.change(screen.getByLabelText("유저 ID"), { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "가".repeat(256) } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "오후 2시 점검" } });
  fireEvent.click(screen.getByRole("button", { name: "발송" }));
  expect(await screen.findByText("255자 이하로 입력하세요.")).toBeInTheDocument();
  expect(mockSend).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "😀".repeat(255) } });
  fireEvent.click(screen.getByRole("button", { name: "발송" }));
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
});

const MAYBE_SAVED = "알림이 이미 저장됐을 수 있으니 알림 목록과 발송 대기열을 확인한 뒤 다시 보내세요.";

test.each([
  ["응답 유실", new Error("network"), "응답을 받지 못했습니다.", true],
  ["서버 오류", new AxiosError("server error", undefined, undefined, undefined, {
    data: { type: "/problems/internal-error", title: "Internal Server Error", status: 500, detail: "서버 내부에 오류가 발생했습니다" },
    status: 500, statusText: "Internal Server Error", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  }), "서버 내부에 오류가 발생했습니다", true],
  ["입력 거절", new AxiosError("bad request", undefined, undefined, undefined, {
    data: { type: "/problems/request-body-invalid", title: "Bad Request", status: 400, detail: "요청 본문이 올바르지 않습니다." },
    status: 400, statusText: "Bad Request", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  }), "요청 본문이 올바르지 않습니다.", false],
  ["형식 없는 거절", new AxiosError("bad request", undefined, undefined, undefined, {
    data: "<html>Bad Request</html>",
    status: 400, statusText: "Bad Request", headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() },
  }), "요청을 처리하지 못했습니다.", false],
])("%s이면 저장 여부에 맞춰 다시 보내기 전 확인할 일을 알린다", async (_label, error, detail, maybeSaved) => {
  mockSend.mockRejectedValue(error);
  renderModal();
  fillAndSend();

  if (maybeSaved) {
    // 저장됐을 수 있는 동안에는 몇 초 뒤 사라지는 알림 대신 창 안에 안내를 남기고 다시 보내는 버튼임을 밝힌다.
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
    expect(within(dialog).getByText(detail)).toBeInTheDocument();
    expect(within(dialog).getByText(MAYBE_SAVED)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
  } else {
    expect(await screen.findByText("발송 실패")).toBeInTheDocument();
    expect(screen.getByText(detail)).toBeInTheDocument();
    expect(screen.queryByText(MAYBE_SAVED)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "발송" })).toBeInTheDocument();
  }
  expect(onClose).not.toHaveBeenCalled();
});

test("응답을 잃은 발송 안내는 그 유저 ID에만 보이고 다른 유저로 바꾸거나 창을 닫았다 열어도 유지한다", async () => {
  mockSend.mockRejectedValue(new Error("network"));
  renderModal();
  fillAndSend();
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();

  // 다른 유저에게는 저장됐을 수 있는 알림이 없으므로 일반 발송으로 보인다.
  fireEvent.change(screen.getByLabelText("유저 ID"), { target: { value: "13" } });
  await waitFor(() => expect(within(dialog).queryByText("발송 결과를 확인하지 못했습니다.")).not.toBeInTheDocument());
  expect(within(dialog).getByRole("button", { name: "발송" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("유저 ID"), { target: { value: "0012" } });
  expect(await within(dialog).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  rerenderPage(<SendNotificationModal open={false} onClose={onClose} />);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  rerenderPage(<SendNotificationModal open onClose={onClose} />);
  const reopened = await screen.findByRole("dialog");
  expect(within(reopened).getByLabelText("유저 ID")).toHaveValue("");
  fireEvent.change(within(reopened).getByLabelText("유저 ID"), { target: { value: "12" } });
  expect(await within(reopened).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(within(reopened).getByText(MAYBE_SAVED)).toBeInTheDocument();
});

test("응답을 잃은 발송 안내는 발송 대기열을 확인하러 다른 화면에 갔다 와서 창을 새로 열어도 유지한다", async () => {
  mockSend.mockRejectedValue(new Error("network"));
  renderModal();
  fillAndSend();
  expect(await screen.findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  rerenderPage(null);
  rerenderPage(<SendNotificationModal open onClose={onClose} />);
  fireEvent.change(screen.getByLabelText("유저 ID"), { target: { value: "12" } });
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
});

test("발송 중 화면을 떠나면 응답을 잃은 결과는 돌아와 같은 유저에게 보내기 전에 안내하고 성공은 다른 화면에 알리지 않는다", async () => {
  let settle!: { resolve: (result: SendCustomNotificationResponse) => void; reject: (error: unknown) => void };
  mockSend.mockImplementation(() => new Promise((resolve, reject) => { settle = { resolve, reject }; }));
  renderModal();
  fillAndSend();
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
  rerenderPage(null);
  await act(async () => settle.reject(new Error("network")));
  // 입력한 유저 ID가 안내에 반영되기 전에 누른 발송은 보내지 않고 안내와 「다시 발송」부터 보여 준다.
  rerenderPage(<SendNotificationModal open onClose={onClose} />);
  fillAndSend();
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("발송 결과를 확인하지 못했습니다.")).toBeInTheDocument();
  expect(mockSend).toHaveBeenCalledTimes(1);

  // 다시 보낸 발송이 화면을 떠난 뒤 성공하면 다른 화면에는 알리지 않고, 돌아와 같은 유저에게 보내기 전에 결과를 알린다.
  fireEvent.click(within(dialog).getByRole("button", { name: "다시 발송" }));
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(2));
  rerenderPage(null);
  await act(async () => settle.resolve({ ...RESULT, sent: 1 }));
  expect(screen.queryByText("알림 발송 완료")).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  rerenderPage(<SendNotificationModal open onClose={onClose} />);
  fireEvent.change(screen.getByLabelText("유저 ID"), { target: { value: "12" } });
  expect(await screen.findByText("이전 발송을 완료했습니다.")).toBeInTheDocument();
  expect(screen.getByText("알림 ID 101 — 전송 1 / 실패 0 / 건너뜀 0")).toBeInTheDocument();
  expect(screen.getByText("같은 알림을 다시 발송하면 인앱 알림이 하나 더 저장되고 푸시도 중복될 수 있습니다.")).toBeInTheDocument();
  expect(screen.queryByText("발송 결과를 확인하지 못했습니다.")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "다시 발송" })).toBeInTheDocument();

  // 이 창에서 다시 보낸 발송이 성공하면 결과를 바로 알리고 이전 결과는 지운다. 다시 열면 같은 유저에게도 일반 발송이다.
  fireEvent.change(screen.getByLabelText("제목"), { target: { value: "점검 안내" } });
  fireEvent.change(screen.getByLabelText("내용"), { target: { value: "오후 2시 점검" } });
  fireEvent.click(screen.getByRole("button", { name: "다시 발송" }));
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(3));
  await act(async () => settle.resolve({ ...RESULT, sent: 1 }));
  expect(await screen.findByText("알림 발송 완료")).toBeInTheDocument();
  expect(onClose).toHaveBeenCalledTimes(1);
  rerenderPage(<SendNotificationModal open={false} onClose={onClose} />);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  rerenderPage(<SendNotificationModal open onClose={onClose} />);
  fireEvent.change(await screen.findByLabelText("유저 ID"), { target: { value: "12" } });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(screen.queryByText("이전 발송을 완료했습니다.")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "발송" })).toBeInTheDocument();
});

test.each([
  [{ deferred: 2 }, "푸시 발송을 보류했습니다", "같은 알림을 다시 발송하면 인앱 알림이 하나 더 저장되고 푸시도 중복될 수 있습니다."],
  [{ alreadyClaimed: 2 }, "다른 경로에서 처리한 발송이 있습니다", "같은 알림을 다시 발송하면 인앱 알림이 하나 더 저장되고 푸시도 중복될 수 있습니다."],
  [{ failed: 1 }, "푸시 발송에 실패했습니다", "인앱 알림은 이미 저장됐으므로 다시 보내면 같은 인앱 알림이 하나 더 저장됩니다."],
  [{ sent: 1, skipped: 1 }, "알림 발송 완료", "같은 알림을 다시 발송하면 인앱 알림이 하나 더 저장되고 푸시도 중복될 수 있습니다."],
])("화면을 떠난 뒤 도착한 결과(%j)도 같은 유저에게 다시 보내기 전에 그대로 알린다", async (counts, title, guidance) => {
  let finish!: () => void;
  mockSend.mockImplementation(() => new Promise((resolve) => { finish = () => resolve({ ...RESULT, ...counts }); }));
  renderModal();
  fillAndSend();
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
  rerenderPage(null);
  await act(async () => finish());
  expect(screen.queryByText(title)).not.toBeInTheDocument();

  // 입력한 유저 ID가 안내에 반영되기 전에 누른 발송은 보내지 않고 이전 결과와 「다시 발송」부터 보여 준다.
  rerenderPage(<SendNotificationModal open onClose={onClose} />);
  fillAndSend();
  const alert = (await screen.findByText("이전 발송 결과를 확인하세요.")).closest(".ant-alert") as HTMLElement;
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(alert).toHaveClass("ant-alert-warning");
  expect(within(alert).getByText(title)).toBeInTheDocument();
  expect(within(alert).getByText(guidance)).toBeInTheDocument();
  expect(screen.queryByText("이전 발송을 완료했습니다.")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "다시 발송" })).toBeInTheDocument();
  // 다른 유저의 발송 창에는 보이지 않는다.
  fireEvent.change(screen.getByLabelText("유저 ID"), { target: { value: "13" } });
  await waitFor(() => expect(screen.queryByText("이전 발송 결과를 확인하세요.")).not.toBeInTheDocument());
});
