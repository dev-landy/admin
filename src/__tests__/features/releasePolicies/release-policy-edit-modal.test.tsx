import "@/test-utils/antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, ConfigProvider } from "antd";
import { AxiosError, AxiosHeaders } from "axios";

import { ReleasePolicyEditModal } from "@/features/releasePolicies/components/ReleasePolicyEditModal";
import type {
  ReleasePolicy,
  UpdateReleasePolicyRequest,
} from "@/features/releasePolicies/types";

type UpdateVariables = { appReleasePolicyId: number; body: UpdateReleasePolicyRequest };
type UpdateOptions = { onSuccess: () => void; onError: (error: unknown) => void };

const mockUpdate = jest.fn();
const onClose = jest.fn();
let mockPending = false;

jest.mock("@/features/releasePolicies/hooks", () => ({
  useUpdateReleasePolicy: () => ({ mutate: mockUpdate, isPending: mockPending }),
}));

const policy: ReleasePolicy = {
  appReleasePolicyId: 3,
  platform: "IOS",
  channel: "PRODUCTION",
  latestBuildNumber: 42,
  latestVersion: "1.4.2",
  minSupportedBuildNumber: 30,
  storeUrl: "https://apps.apple.com/app/id123456789",
  forceUpdateTitle: "업데이트가 필요합니다",
  forceUpdateMessage: "계속 사용하려면 최신 버전으로 업데이트하세요.",
  softUpdateTitle: "새 버전이 있습니다",
  softUpdateMessage: "지금 업데이트하면 더 편하게 쓸 수 있습니다.",
  createdAt: "2026-08-01T09:00:00",
  updatedAt: "2026-09-01T12:00:00",
};

const LATEST_BUILD_LABEL = "최신 빌드 번호";
const MIN_BUILD_LABEL = "최소 지원 빌드 번호";

// 서버의 릴리즈 정책 거절 응답이다. title은 HTTP 표준 문구, detail은 서버 오류 메시지다.
function releasePolicyInvalid(): AxiosError {
  return new AxiosError("unprocessable", undefined, undefined, undefined, {
    data: {
      type: "/problems/release-policy-invalid",
      title: "Unprocessable Content",
      status: 422,
      detail: "릴리즈 정책 값이 올바르지 않습니다.",
    },
    status: 422,
    statusText: "Unprocessable Content",
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

async function openModal(target: ReleasePolicy = policy): Promise<HTMLElement> {
  render(
    <ConfigProvider theme={{ token: { motion: false } }}><App>
      <ReleasePolicyEditModal policy={target} onClose={onClose} />
    </App></ConfigProvider>,
  );
  const dialog = await screen.findByRole("dialog", { name: "릴리즈 정책 수정" });
  // dialog 존재만으로 편집 준비를 가정하지 않고 사용자가 볼 실제 초기값을 기다린다.
  await waitFor(() => {
    expect(within(dialog).getByLabelText("최신 버전")).toHaveValue(target.latestVersion);
    expect(within(dialog).getByLabelText(LATEST_BUILD_LABEL)).toHaveValue(String(target.latestBuildNumber));
    expect(within(dialog).getByLabelText(MIN_BUILD_LABEL)).toHaveValue(String(target.minSupportedBuildNumber));
  });
  return dialog;
}

beforeEach(() => {
  mockUpdate.mockReset();
  onClose.mockReset();
  mockPending = false;
});

test("수정 모달은 현재 정책 값으로 채워지고 플랫폼·채널은 읽기 전용으로 보여준다", async () => {
  const dialog = await openModal();

  expect(within(dialog).getByText("IOS")).toBeInTheDocument();
  expect(within(dialog).getByText("PRODUCTION")).toBeInTheDocument();
  // 플랫폼·채널은 식별자라 입력 항목으로 열리지 않는다.
  expect(within(dialog).queryByLabelText("플랫폼")).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText("채널")).not.toBeInTheDocument();

  expect(within(dialog).getByLabelText("최신 버전")).toHaveValue("1.4.2");
  expect(within(dialog).getByLabelText(LATEST_BUILD_LABEL)).toHaveValue("42");
  expect(within(dialog).getByLabelText(MIN_BUILD_LABEL)).toHaveValue("30");
  expect(within(dialog).getByLabelText("스토어 URL")).toHaveValue(
    "https://apps.apple.com/app/id123456789",
  );
  expect(within(dialog).getByLabelText("강제 업데이트 제목")).toHaveValue("업데이트가 필요합니다");
  expect(within(dialog).getByLabelText("강제 업데이트 메시지")).toHaveValue(
    "계속 사용하려면 최신 버전으로 업데이트하세요.",
  );
  expect(within(dialog).getByLabelText("소프트 업데이트 제목")).toHaveValue("새 버전이 있습니다");
  expect(within(dialog).getByLabelText("소프트 업데이트 메시지")).toHaveValue(
    "지금 업데이트하면 더 편하게 쓸 수 있습니다.",
  );
});

test.each([
  ["PRODUCTION", "앱은 다음 실행 때 저장한 값을 확인합니다."],
  ["PREVIEW", "이 채널의 값은 저장해도 앱 동작을 바꾸지 않습니다."],
] as const)("%s 정책은 앱이 저장한 값을 언제 쓰는지 안내한다", async (channel, notice) => {
  const dialog = await openModal({ ...policy, channel });
  expect(within(dialog).getByText(notice, { exact: false })).toBeInTheDocument();
});

test("수정한 값 전체를 정책 ID와 함께 보낸다", async () => {
  const dialog = await openModal();

  fireEvent.change(within(dialog).getByLabelText("최신 버전"), { target: { value: "1.5.0" } });
  fireEvent.change(within(dialog).getByLabelText(LATEST_BUILD_LABEL), { target: { value: "43" } });
  fireEvent.change(within(dialog).getByLabelText(MIN_BUILD_LABEL), { target: { value: "40" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  await waitFor(() => {
    expect(mockUpdate).toHaveBeenCalledWith(
      {
        appReleasePolicyId: 3,
        body: {
          latestBuildNumber: 43,
          latestVersion: "1.5.0",
          minSupportedBuildNumber: 40,
          storeUrl: "https://apps.apple.com/app/id123456789",
          forceUpdateTitle: "업데이트가 필요합니다",
          forceUpdateMessage: "계속 사용하려면 최신 버전으로 업데이트하세요.",
          softUpdateTitle: "새 버전이 있습니다",
          softUpdateMessage: "지금 업데이트하면 더 편하게 쓸 수 있습니다.",
        },
      },
      expect.any(Object),
    );
  });
});

test("최소 지원 빌드 번호가 최신 빌드 번호보다 크면 저장하지 않고 이유를 알린다", async () => {
  const dialog = await openModal();

  const minimumBuild = within(dialog).getByLabelText(MIN_BUILD_LABEL);
  fireEvent.focus(minimumBuild);
  fireEvent.change(minimumBuild, { target: { value: "99" } });
  fireEvent.blur(minimumBuild);
  expect(minimumBuild).toHaveValue("99");
  expect(within(dialog).getByLabelText(LATEST_BUILD_LABEL)).toHaveValue("42");
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(
    await within(dialog).findByText("최소 지원 빌드 번호는 최신 빌드 번호보다 클 수 없습니다."),
  ).toBeInTheDocument();
  expect(mockUpdate).not.toHaveBeenCalled();
});

test("최신 빌드 번호를 낮추면 최소 지원 빌드 번호 규칙을 다시 확인한다", async () => {
  const dialog = await openModal();

  fireEvent.change(within(dialog).getByLabelText(LATEST_BUILD_LABEL), { target: { value: "10" } });

  expect(
    await within(dialog).findByText("최소 지원 빌드 번호는 최신 빌드 번호보다 클 수 없습니다."),
  ).toBeInTheDocument();
});

test("빌드 번호가 정수가 아니거나 비어 있으면 저장하지 않는다", async () => {
  const dialog = await openModal();

  fireEvent.change(within(dialog).getByLabelText(LATEST_BUILD_LABEL), { target: { value: "1.5" } });
  fireEvent.change(within(dialog).getByLabelText(MIN_BUILD_LABEL), { target: { value: "" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await within(dialog).findByText("1~2,147,483,647 사이의 정수를 입력하세요.")).toBeInTheDocument();
  expect(within(dialog).getByText("최소 지원 빌드 번호를 입력하세요.")).toBeInTheDocument();
  expect(mockUpdate).not.toHaveBeenCalled();
});

// 숫자 입력 컴포넌트는 쉼표·공백을 지우거나 반올림해 다른 빌드 번호를 만들 수 있다.
test.each([
  [MIN_BUILD_LABEL, "40.9"],
  [MIN_BUILD_LABEL, "0"],
  [MIN_BUILD_LABEL, "40,9"],
  [MIN_BUILD_LABEL, "4 1"],
  [MIN_BUILD_LABEL, "40.9999999999999999"],
  [MIN_BUILD_LABEL, "40x"],
  [LATEST_BUILD_LABEL, "2147483647.4"],
  [LATEST_BUILD_LABEL, "4e1"],
])("%s에 %s를 넣고 blur해도 다른 번호로 바꾸지 않고 저장 전에 거절한다", async (label, value) => {
  const dialog = await openModal();
  const input = within(dialog).getByLabelText(label);

  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await within(dialog).findByText("1~2,147,483,647 사이의 정수를 입력하세요.")).toBeInTheDocument();
  expect(input).toHaveValue(value);
  expect(mockUpdate).not.toHaveBeenCalled();
});

test("빌드 번호가 서버의 정수 상한을 넘으면 입력값을 바꾸지 않고 저장을 막으며 상한값은 저장한다", async () => {
  const dialog = await openModal();
  const latestBuild = within(dialog).getByLabelText(LATEST_BUILD_LABEL);

  fireEvent.focus(latestBuild);
  fireEvent.change(latestBuild, { target: { value: "2147483648" } });
  fireEvent.blur(latestBuild);
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await within(dialog).findByText("1~2,147,483,647 사이의 정수를 입력하세요.")).toBeInTheDocument();
  expect(latestBuild).toHaveValue("2147483648");
  expect(mockUpdate).not.toHaveBeenCalled();

  fireEvent.change(latestBuild, { target: { value: "2147483647" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith(
    { appReleasePolicyId: 3, body: expect.objectContaining({ latestBuildNumber: 2147483647, minSupportedBuildNumber: 30 }) },
    expect.any(Object),
  ));
});

test("스토어 URL이 http/https 주소가 아니면 저장하지 않고 안내를 한 번만 보여준다", async () => {
  const dialog = await openModal();

  fireEvent.change(within(dialog).getByLabelText("스토어 URL"), { target: { value: "스토어" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(
    await within(dialog).findByText("http 또는 https로 시작하는 URL을 입력하세요."),
  ).toBeInTheDocument();
  expect(mockUpdate).not.toHaveBeenCalled();
});

test("문구를 비우면 저장하지 않는다", async () => {
  const dialog = await openModal();

  fireEvent.change(within(dialog).getByLabelText("강제 업데이트 메시지"), {
    target: { value: "   " },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(
    await within(dialog).findByText("강제 업데이트 메시지를 입력하세요."),
  ).toBeInTheDocument();
  expect(mockUpdate).not.toHaveBeenCalled();
});

test("수정에 성공하면 어떤 정책을 바꿨는지 알리고 모달을 닫는다", async () => {
  mockUpdate.mockImplementation((_variables: UpdateVariables, options: UpdateOptions) => {
    options.onSuccess();
  });
  const dialog = await openModal();

  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(
    await screen.findByText("IOS PRODUCTION 릴리즈 정책이 수정되었습니다."),
  ).toBeInTheDocument();
  expect(onClose).toHaveBeenCalled();
});

test("수정에 실패하면 한국어 제목과 서버가 알려준 이유를 보여주고 HTTP 표준 문구는 보이지 않는다", async () => {
  mockUpdate.mockImplementation((_variables: UpdateVariables, options: UpdateOptions) => {
    options.onError(releasePolicyInvalid());
  });
  const dialog = await openModal();

  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

  expect(await screen.findByText("릴리즈 정책 수정 실패")).toBeInTheDocument();
  expect(screen.getByText("릴리즈 정책 값이 올바르지 않습니다.")).toBeInTheDocument();
  expect(screen.queryByText("Unprocessable Content")).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
});

test("정책 저장 중에는 입력·취소·중복 저장을 막는다", async () => {
  mockPending = true;
  const dialog = await openModal();
  expect(within(dialog).getByLabelText("최신 버전")).toBeDisabled();
  expect(within(dialog).getByRole("button", { name: "취소" })).toBeDisabled();
  const save = within(dialog).getByRole("button", { name: /저장$/ });
  expect(save).toBeDisabled();
  fireEvent.click(save);
  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test("업데이트 안내 문구가 서버 컬럼 길이를 넘으면 저장하지 않는다", async () => {
  const dialog = await openModal();
  fireEvent.change(within(dialog).getByLabelText("강제 업데이트 메시지"), { target: { value: "가".repeat(256) } });
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  expect(await within(dialog).findByText("255자 이하로 입력하세요.")).toBeInTheDocument();
  expect(mockUpdate).not.toHaveBeenCalled();
});
