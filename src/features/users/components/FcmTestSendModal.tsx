"use client";

import { useEffect, useRef } from "react";
import { Alert, App, Form, Input, Modal } from "antd";

import { FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE } from "@/features/fcm/api";
import { FcmSendOutcomeAlert } from "@/features/fcm/components/FcmSendOutcomeAlert";
import { useIsSendingToToken, useSendToToken } from "@/features/fcm/hooks";
import { toFcmSendFailure, useFcmSendOutcomes } from "@/features/fcm/useFcmSendOutcomes";
import { parseProblemDetail } from "@/lib/api/problem";
import { maxTextLengthRule } from "@/lib/form/rules";

/** `userId`는 토큰 목록을 확인한 사용자 상세의 유저이며, 서버가 발송 직전에 토큰 소유자와 대조한다. */
type Props = { open: boolean; onClose: () => void; userId: number; fcmTokenId: number | null };

type FormValues = { title: string; body: string };

const PENDING_ELSEWHERE_TITLE = "이전 발송의 응답을 기다리는 중입니다. 결과를 받으면 보낼 수 있습니다.";

export function FcmTestSendModal({ open, onClose, userId, fcmTokenId }: Props) {
  const { notification } = App.useApp();
  const { mutateAsync: send, isPending } = useSendToToken();
  // 화면을 떠나기 전에 보낸 발송도 응답을 받아 결과를 남기기 전에는 다시 보내지 않는다.
  const sendPending = useIsSendingToToken();
  const [form] = Form.useForm<FormValues>();
  // 인앱 알림이 저장됐거나 저장됐을 수 있는 결과는 창을 닫았다 열거나 FCM 테스트 화면에서 보냈어도 같은 토큰으로
  // 다시 보내기 전에 창 안에 안내한다.
  const { outcomeOf, recordOutcome } = useFcmSendOutcomes();
  const outcome = open ? outcomeOf(userId, fcmTokenId) : undefined;

  const generation = useRef(0);
  const sending = useRef(false);
  useEffect(() => {
    generation.current += 1;
    sending.current = false;
    if (open) form.resetFields();
    return () => { generation.current += 1; };
  }, [open, userId, fcmTokenId, form]);

  function handleOk() {
    if (!open || fcmTokenId === null || sendPending || sending.current) return;
    form.submit();
  }

  // 응답은 창을 닫거나 화면을 떠나도 기다린다. 발송 결과는 그 뒤에 도착해도 보낸 토큰에 남긴다.
  async function handleFinish(values: FormValues) {
    if (!open || fcmTokenId === null || sendPending || sending.current) return;
    sending.current = true;
    const requestGeneration = generation.current;
    try {
      const res = await send({ fcmTokenId, expectedUserId: userId, ...values });
      // 다른 토큰의 창으로 바뀌었거나 화면을 떠난 뒤 도착한 완료는 지금 창을 닫지 않고 보낸 토큰에 남긴다.
      if (requestGeneration !== generation.current) {
        recordOutcome(userId, fcmTokenId, { kind: "sent", messageId: res.messageId });
        return;
      }
      notification.success({
        title: "테스트 발송 완료",
        description: `messageId: ${res.messageId}`,
      });
      recordOutcome(userId, fcmTokenId, undefined);
      form.resetFields();
      onClose();
    } catch (err) {
      // 인앱 알림이 저장됐거나 저장됐을 수 있으면 초안을 남기고 창 안에 안내한다. 다른 토큰의 창으로 바뀌었거나
      // 화면을 떠난 뒤 도착해도 보낸 토큰에 남긴다.
      const failure = toFcmSendFailure(err);
      if (failure) recordOutcome(userId, fcmTokenId, failure);
      if (failure || requestGeneration !== generation.current) return;
      const p = parseProblemDetail(err);
      if (p?.type === FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE) {
        // 창을 연 뒤 토큰이 비활성화됐거나 다른 유저의 기기가 되어 서버가 아무것도 만들지 않았다. 같은 토큰으로
        // 다시 보내지 않도록 창을 닫고, 발송 훅이 다시 불러오는 토큰 목록에서 대상을 고르게 한다.
        notification.error({ title: "테스트 발송 실패", description: <><div>{p.detail}</div>
          <div>인앱 알림도 저장하지 않았습니다. 토큰 목록을 다시 불러오니 발송할 토큰을 다시 확인하세요.</div></> });
        form.resetFields();
        onClose();
        return;
      }
      notification.error({ title: "테스트 발송 실패", description: p?.detail ?? "요청을 처리하지 못했습니다." });
    } finally {
      if (requestGeneration === generation.current) sending.current = false;
    }
  }

  function handleCancel() {
    if (isPending || sending.current) return;
    form.resetFields();
    onClose();
  }

  return (
    <Modal
      title={`FCM 테스트 발송 (토큰 #${fcmTokenId ?? "-"})`}
      open={open}
      onOk={handleOk}
      onCancel={handleCancel}
      okText={outcome ? "다시 발송" : "발송"}
      cancelText="취소"
      confirmLoading={isPending}
      okButtonProps={{ loading: sendPending }}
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
      {sendPending && !isPending && <Alert type="info" showIcon style={{ marginTop: 16 }} title={PENDING_ELSEWHERE_TITLE} />}
      {outcome && <FcmSendOutcomeAlert outcome={outcome} style={{ marginTop: 16 }} />}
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
