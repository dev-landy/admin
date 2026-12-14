"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, App, Form, Input, Modal } from "antd";

import { FCM_FAILED_PROBLEM_TYPE, FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE } from "@/features/fcm/api";
import { useSendToToken } from "@/features/fcm/hooks";
import { isOutcomeUnknown, parseProblemDetail } from "@/lib/api/problem";
import { maxTextLengthRule } from "@/lib/form/rules";

/** `userId`는 토큰 목록을 확인한 사용자 상세의 유저이며, 서버가 발송 직전에 토큰 소유자와 대조한다. */
type Props = { open: boolean; onClose: () => void; userId: number; fcmTokenId: number | null };

type FormValues = { title: string; body: string };

const MAYBE_SAVED_GUIDANCE = "인앱 알림이 이미 저장됐을 수 있으니 알림 목록에서 확인한 뒤 다시 보내세요.";

export function FcmTestSendModal({ open, onClose, userId, fcmTokenId }: Props) {
  const { notification } = App.useApp();
  const { mutate: send, isPending } = useSendToToken();
  const [form] = Form.useForm<FormValues>();
  // 응답을 받지 못한 발송의 서버 설명이다. 인앱 알림이 저장됐을 수 있으므로 다시 보내기 전까지 창 안에 안내를 남긴다.
  const [uncertain, setUncertain] = useState<{ userId: number; fcmTokenId: number; detail: string } | null>(null);
  const uncertainDetail = open && uncertain?.userId === userId && uncertain.fcmTokenId === fcmTokenId ? uncertain.detail : null;

  const generation = useRef(0);
  const sending = useRef(false);
  useEffect(() => {
    generation.current += 1;
    sending.current = false;
    if (open) form.resetFields();
    return () => { generation.current += 1; };
  }, [open, userId, fcmTokenId, form]);

  function handleOk() {
    if (!open || fcmTokenId === null || isPending || sending.current) return;
    form.submit();
  }

  function handleFinish(values: FormValues) {
    if (!open || fcmTokenId === null || isPending || sending.current) return;
    sending.current = true;
    const requestGeneration = generation.current;
      send(
        { fcmTokenId, expectedUserId: userId, ...values },
        {
          onSuccess: (res) => {
            if (requestGeneration !== generation.current) return;
            notification.success({
              title: "테스트 발송 완료",
              description: `messageId: ${res.messageId}`,
            });
            setUncertain(null);
            form.resetFields();
            onClose();
          },
          onError: (err) => {
            if (requestGeneration !== generation.current) return;
            const p = parseProblemDetail(err);
            if (p?.type === FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE) {
              // 창을 연 뒤 토큰이 비활성화됐거나 다른 유저의 기기가 되어 서버가 아무것도 만들지 않았다. 같은 토큰으로
              // 다시 보내지 않도록 창을 닫고, 발송 훅이 다시 불러오는 토큰 목록에서 대상을 고르게 한다.
              notification.error({ title: "테스트 발송 실패", description: <><div>{p.detail}</div>
                <div>인앱 알림도 저장하지 않았습니다. 토큰 목록을 다시 불러오니 발송할 토큰을 다시 확인하세요.</div></> });
              setUncertain(null);
              form.resetFields();
              onClose();
              return;
            }
            if (p?.type === FCM_FAILED_PROBLEM_TYPE) {
              // 인앱 알림은 이미 저장됐고 푸시만 실패했다. 초안은 남기되 다시 보내면 알림이 중복된다는 점을 알린다.
              notification.error({ title: "테스트 푸시 발송 실패", description: <><div>{p.detail}</div>
                <div>인앱 알림은 이미 저장됐으므로 다시 보내면 같은 인앱 알림이 하나 더 저장됩니다.</div></> });
              return;
            }
            // 4xx는 저장 전에 거절된 요청이다. 서버 오류나 응답 유실이면 인앱 알림이 이미 저장됐을 수 있다.
            if (isOutcomeUnknown(err)) {
              setUncertain({ userId, fcmTokenId, detail: p?.detail ?? "응답을 받지 못했습니다." });
              return;
            }
            notification.error({ title: "테스트 발송 실패", description: p?.detail ?? "요청을 처리하지 못했습니다." });
          },
          onSettled: () => { if (requestGeneration === generation.current) sending.current = false; },
        },
      );
  }

  function handleCancel() {
    if (isPending || sending.current) return;
    setUncertain(null);
    form.resetFields();
    onClose();
  }

  return (
    <Modal
      title={`FCM 테스트 발송 (토큰 #${fcmTokenId ?? "-"})`}
      open={open}
      onOk={handleOk}
      onCancel={handleCancel}
      okText={uncertainDetail === null ? "발송" : "다시 발송"}
      cancelText="취소"
      confirmLoading={isPending}
      cancelButtonProps={{ disabled: isPending }}
      closable={!isPending}
      keyboard={!isPending}
      mask={{ closable: !isPending }}
    >
      <Alert
        type="info"
        showIcon
        title="CUSTOM 인앱 알림으로 저장되며, outbox 없이 선택한 토큰에 직접 발송됩니다."
      />
      {uncertainDetail !== null && <Alert type="warning" showIcon style={{ marginTop: 16 }} title="발송 결과를 확인하지 못했습니다."
        description={<><div>{uncertainDetail}</div><div>{MAYBE_SAVED_GUIDANCE}</div></>} />}
      <Form form={form} layout="vertical" style={{ marginTop: 16 }} onFinish={handleFinish} disabled={isPending} scrollToFirstError={{ focus: true }}>
        <Form.Item
          label="제목"
          name="title"
          rules={[{ required: true, whitespace: true, message: "제목을 입력하세요." }, maxTextLengthRule]}
        >
          <Input placeholder="테스트 알림" />
        </Form.Item>
        <Form.Item
          label="내용"
          name="body"
          rules={[{ required: true, whitespace: true, message: "내용을 입력하세요." }, maxTextLengthRule]}
        >
          <Input.TextArea rows={4} placeholder="테스트 메시지입니다." />
        </Form.Item>
      </Form>
    </Modal>
  );
}
