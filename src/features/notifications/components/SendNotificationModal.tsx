"use client";

import { useEffect, useRef } from "react";
import { Alert, App, Form, Input, Modal, Typography } from "antd";

import { useSessionRecords } from "@/components/SessionRecords";
import { isOutcomeUnknown, parseProblemDetail } from "@/lib/api/problem";
import { integerTextRule, maxTextLengthRule, parseIntegerText } from "@/lib/form/rules";
import { useIsSendingCustomNotification, useSendCustomNotification } from "../hooks";
import type { SendCustomNotificationResponse } from "../types";

const { Text } = Typography;

type Props = { open: boolean; onClose: () => void };

const MAYBE_SAVED_GUIDANCE = "알림이 이미 저장됐을 수 있으니 알림 목록과 발송 대기열을 확인한 뒤 다시 보내세요.";

type FormValues = { userId: string; title: string; body: string };

const uncertainKey = (userId: number) => `custom-notification-send/${userId}`;
const PENDING_ELSEWHERE_TITLE = "이전 발송의 응답을 기다리는 중입니다. 결과를 받으면 보낼 수 있습니다.";

type SendFeedback = {
  level: "success" | "warning";
  title: string;
  description: React.ReactNode;
  // 다른 경로가 선점했거나 복구 모드로 보류한 경우는 읽기 전에 사라지면 안 된다. 0이면 자동으로 닫히지 않는다.
  duration?: number;
};

function formatCounts(result: SendCustomNotificationResponse): string {
  return `전송 ${result.sent} / 실패 ${result.failed} / 건너뜀 ${result.skipped}`;
}

// 0/0/0은 그 자체로는 "보낼 대상이 없었다"와 "다른 경로가 이미 가져갔다"를 구분하지 못한다.
// 뒤쪽을 앞쪽으로 오해하면 재발송으로 인앱 알림과 푸시가 모두 중복되므로 문구를 따로 만든다.
function toFeedback(result: SendCustomNotificationResponse): SendFeedback {
  if (result.alreadyClaimed > 0) {
    return {
      level: "warning",
      title: "다른 경로에서 발송을 처리 중입니다",
      description: (
        <>
          <div>알림 ID {result.notificationId}</div>
          <div>
            다른 발송 경로가 {result.alreadyClaimed}건을 먼저 가져갔습니다. 발송 누락을 뜻하지 않으며,
            결과는 알림 Outbox에서 확인하세요.
          </div>
          <div>같은 알림을 다시 발송하면 인앱 알림과 푸시가 중복됩니다.</div>
          <div>이번 요청이 처리한 건: {formatCounts(result)}</div>
        </>
      ),
      duration: 0,
    };
  }

  // 복구 모드의 서버는 알림과 발송 대기열만 저장하고 푸시를 보내지 않아 전송·실패·건너뜀이 모두 0이다.
  // 대상 없음으로 읽고 재발송하면 복구 모드 해제 뒤 인앱 알림과 푸시가 중복되므로 보류한 건수를 따로 알린다.
  const deferred = result.deferred ?? 0;
  if (deferred > 0) {
    return {
      level: "warning",
      title: "푸시 발송을 보류했습니다",
      description: (
        <>
          <div>알림 ID {result.notificationId}</div>
          <div>복구 모드라 푸시 {deferred}건을 보내지 않고 대기열에 남겼습니다. 복구 모드를 해제한 뒤 첫 발송 때 보냅니다.</div>
          <div>같은 알림을 다시 발송하면 인앱 알림과 푸시가 중복됩니다.</div>
        </>
      ),
      duration: 0,
    };
  }

  if (result.sent === 0 && result.failed === 0 && result.skipped === 0) {
    return {
      level: "warning",
      title: "발송 대상이 없습니다",
      description: (
        <>
          <div>알림 ID {result.notificationId}</div>
          <div>활성 FCM 토큰이 없어 발송할 대상이 없습니다. 전송된 푸시가 없습니다.</div>
        </>
      ),
    };
  }

  return {
    level: result.failed > 0 || result.skipped > 0 ? "warning" : "success",
    title: result.sent === 0 && result.failed > 0 ? "푸시 발송에 실패했습니다" : "알림 발송 완료",
    description: (
      <Text>
        알림 ID {result.notificationId} — {formatCounts(result)}
      </Text>
    ),
  };
}

export function SendNotificationModal({ open, onClose }: Props) {
  const { notification } = App.useApp();
  const { mutateAsync: send, isPending } = useSendCustomNotification();
  // 화면을 떠나기 전에 보낸 발송도 응답을 받아 결과를 남기기 전에는 다시 보내지 않는다.
  const sendPending = useIsSendingCustomNotification();
  const [form] = Form.useForm<FormValues>();
  // 응답을 받지 못한 발송의 서버 설명을 유저별로 로그인한 동안 남긴다. 그 유저에게 알림이 저장됐을 수 있으므로 창을
  // 닫았다 열거나 발송 대기열을 확인하러 다른 화면에 갔다 와도 같은 유저에게 다시 보내 성공하기 전까지 창 안에 안내한다.
  const records = useSessionRecords();
  const targetUserId = parseIntegerText(Form.useWatch("userId", form), 1, Number.MAX_SAFE_INTEGER);
  const uncertainDetail = targetUserId === undefined ? undefined : records.get(uncertainKey(targetUserId)) as string | undefined;
  const sending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // 응답은 화면을 떠나도 기다려 결과를 유저별 기록에 남긴다. 떠난 뒤 도착한 결과로 다른 화면에 알리지 않는다.
  async function handleOk() {
    if (sendPending || sending.current) return;
    sending.current = true;
    try {
      let values: FormValues;
      try {
        values = await form.validateFields();
      } catch {
        return;
      }
      const userId = parseIntegerText(values.userId, 1, Number.MAX_SAFE_INTEGER);
      if (userId === undefined) return;
      try {
        const res = await send({ ...values, userId });
        records.set(uncertainKey(userId), undefined);
        if (!mounted.current) return;
        const { level, ...args } = toFeedback(res);
        notification[level](args);
        form.resetFields();
        onClose();
      } catch (err) {
        const p = parseProblemDetail(err);
        // 4xx는 저장 전에 거절된 요청이다. 서버 오류나 응답 유실이면 알림과 outbox가 이미 저장됐을 수 있다.
        if (isOutcomeUnknown(err)) {
          records.set(uncertainKey(userId), p?.detail ?? "응답을 받지 못했습니다.");
          return;
        }
        if (mounted.current) notification.error({ title: "발송 실패", description: p?.detail ?? "요청을 처리하지 못했습니다." });
      }
    } finally {
      sending.current = false;
    }
  }

  function handleCancel() {
    if (isPending || sending.current) return;
    form.resetFields();
    onClose();
  }

  return (
    <Modal
      title="커스텀 알림 발송"
      classNames={{ root: "admin-sheet-modal" }}
      open={open}
      onOk={() => void handleOk()}
      onCancel={handleCancel}
      okText={uncertainDetail === undefined ? "발송" : "다시 발송"}
      cancelText="취소"
      confirmLoading={isPending}
      okButtonProps={{ disabled: sendPending, loading: sendPending }}
      cancelButtonProps={{ disabled: isPending }}
      closable={!isPending}
      mask={{ closable: !isPending }}
      keyboard={!isPending}
    >
      <Typography.Paragraph type="secondary">입력한 유저에게 인앱 알림을 저장하고 활성 기기로 푸시를 발송합니다.</Typography.Paragraph>
      {sendPending && !isPending && <Alert type="info" showIcon title={PENDING_ELSEWHERE_TITLE} style={{ marginBottom: 16 }} />}
      {uncertainDetail !== undefined && <Alert type="warning" showIcon title="발송 결과를 확인하지 못했습니다."
        description={<><div>{uncertainDetail}</div><div>{MAYBE_SAVED_GUIDANCE}</div></>} />}
      <Form name="send-custom-notification" form={form} layout="vertical" disabled={isPending} style={{ marginTop: 16 }}>
        {/* 입력한 원문을 그대로 검증한다. 숫자 입력 컴포넌트는 12,6을 126으로, 12.6을 13으로 바꿔 다른 유저에게 발송되게 한다. */}
        <Form.Item
          label="유저 ID"
          name="userId"
          rules={[
            { required: true, message: "유저 ID를 입력하세요." },
            integerTextRule(1, Number.MAX_SAFE_INTEGER, "1 이상의 정수 ID를 입력하세요."),
          ]}
        >
          <Input inputMode="numeric" autoComplete="off" placeholder="12" />
        </Form.Item>
        <Form.Item
          label="제목"
          name="title"
          rules={[{ required: true, whitespace: true, message: "제목을 입력하세요." }, maxTextLengthRule]}
        >
          <Input placeholder="공지사항" />
        </Form.Item>
        <Form.Item
          label="내용"
          name="body"
          rules={[{ required: true, whitespace: true, message: "내용을 입력하세요." }, maxTextLengthRule]}
        >
          <Input.TextArea rows={4} placeholder="안녕하세요, 운영팀입니다." />
        </Form.Item>
      </Form>
    </Modal>
  );
}
