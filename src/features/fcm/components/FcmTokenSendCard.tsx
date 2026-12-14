"use client";

import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, App, Button, Card, Form, Input, Modal, Pagination, Select, Space, Tooltip, Typography } from "antd";

import { UserLookupSelect } from "@/components/EntityLookupSelect";
import { EntityCell } from "@/components/EntityCell";
import { FilterMore } from "@/components/FilterMore";
import { FilterActions } from "@/components/FilterActions";
import { fetchUserFcmTokens } from "@/features/users/api";
import { userKeys } from "@/features/users/hooks";
import type { FcmToken } from "@/features/users/types";
import { formatDateTime } from "@/lib/format/date";
import { optionalPositiveInteger } from "@/lib/navigation/listParams";
import { isOutcomeUnknown, parseProblemDetail } from "@/lib/api/problem";
import { integerTextRule, maxTextLengthRule, parseIntegerText } from "@/lib/form/rules";
import { FCM_FAILED_PROBLEM_TYPE, FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE } from "../api";
import { useSendToToken } from "../hooks";
import styles from "./FcmTokenSendCard.module.css";

type FormValues = { title: string; body: string };
type Selection = { source: string; userId?: number; tokenId?: number; exactId?: number; page: number };
type Confirmation = { userId: number; token: FcmToken; values: FormValues };
const PAGE_SIZE = 20;
const MAYBE_SAVED_GUIDANCE = "인앱 알림이 이미 저장됐을 수 있으니 알림 목록에서 확인한 뒤 다시 보내세요.";

export function FcmTokenSendCard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const source = `${searchParams.get("userId") ?? ""}/${searchParams.get("fcmTokenId") ?? ""}`;
  const readSelection = (): Selection => ({
    source, userId: optionalPositiveInteger(searchParams.get("userId")),
    tokenId: optionalPositiveInteger(searchParams.get("fcmTokenId")),
    exactId: optionalPositiveInteger(searchParams.get("fcmTokenId")), page: 1,
  });
  const [selection, setSelection] = useState(readSelection);
  // 브라우저 기록 이동으로 발송 대상이 바뀌어도 대상과 별개인 메시지 초안은 유지한다.
  if (selection.source !== source) {
    const restored = readSelection();
    setSelection(restored.userId === selection.userId && restored.tokenId === selection.tokenId
      ? { ...selection, source } : restored);
  }
  const { notification } = App.useApp();
  const { mutateAsync: send, isPending } = useSendToToken();
  const [form] = Form.useForm<FormValues>();
  const [idForm] = Form.useForm<{ fcmTokenId: string }>();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  if (confirmation && (confirmation.userId !== selection.userId || confirmation.token.fcmTokenId !== selection.tokenId)) setConfirmation(null);
  const [sending, setSending] = useState(false);
  // 응답을 받지 못한 발송의 대상과 서버 설명이다. 인앱 알림이 저장됐을 수 있으므로 같은 대상으로 다시 보내기 전까지 안내를 남긴다.
  const [uncertain, setUncertain] = useState<{ userId: number; tokenId: number; detail: string } | null>(null);
  const uncertainDetail = uncertain && uncertain.userId === selection.userId && uncertain.tokenId === selection.tokenId ? uncertain.detail : null;
  const busy = useRef(false);
  const generation = useRef(0);
  const locked = isPending || sending;
  const tokenFilters = { fcmTokenId: selection.exactId };
  const tokens = useQuery({
    queryKey: userKeys.fcmTokenPage(selection.userId ?? 0, selection.page, PAGE_SIZE, tokenFilters),
    queryFn: () => fetchUserFcmTokens(selection.userId!, { ...tokenFilters, page: selection.page, size: PAGE_SIZE }),
    enabled: selection.userId !== undefined,
  });
  const registered = (tokens.data?.fcmTokens ?? []).filter((token) => token.userId === selection.userId);
  const target = registered.find((token) => token.fcmTokenId === selection.tokenId);
  const verified = target !== undefined && !tokens.isFetching && !tokens.isError;
  const sendReasonId = useId();
  const sendDisabledReason = verified ? undefined : "등록 기기를 확인·선택하면 발송할 수 있습니다.";
  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; };
  }, [selection.userId, selection.tokenId]);

  function writeTarget(userId?: number, tokenId?: number) {
    const params = new URLSearchParams(searchParams.toString());
    if (userId === undefined) params.delete("userId"); else params.set("userId", String(userId));
    if (tokenId === undefined) params.delete("fcmTokenId"); else params.set("fcmTokenId", String(tokenId));
    router.replace(`/fcm${params.size ? `?${params}` : ""}`, { scroll: false });
  }
  function selectUser(userId?: number) {
    if (locked) return;
    setSelection({ source: selection.source, userId, page: 1 });
    idForm.resetFields();
    writeTarget(userId);
  }
  function selectToken(tokenId?: number) {
    if (locked) return;
    setSelection({ ...selection, tokenId });
    writeTarget(selection.userId, tokenId);
  }
  function findToken(values: { fcmTokenId: string }) {
    const fcmTokenId = parseIntegerText(values.fcmTokenId, 1, Number.MAX_SAFE_INTEGER);
    if (locked || selection.userId === undefined || fcmTokenId === undefined) return;
    setSelection({ ...selection, tokenId: fcmTokenId, exactId: fcmTokenId, page: 1 });
    writeTarget(selection.userId, fcmTokenId);
  }
  function showAllTokens() {
    if (locked) return;
    setSelection({ ...selection, tokenId: undefined, exactId: undefined, page: 1 });
    idForm.resetFields();
    writeTarget(selection.userId);
  }
  function prepareSend(values: FormValues) {
    if (locked || busy.current || !verified || selection.userId === undefined) return;
    setConfirmation({ userId: selection.userId, token: target, values });
  }
  async function confirmSend() {
    if (locked || busy.current || !confirmation || !verified || confirmation.token.fcmTokenId !== target.fcmTokenId || confirmation.userId !== selection.userId) return;
    busy.current = true;
    setSending(true);
    const requestGeneration = generation.current;
    try {
      const result = await send({ fcmTokenId: confirmation.token.fcmTokenId, expectedUserId: confirmation.userId, ...confirmation.values });
      if (requestGeneration !== generation.current) return;
      notification.success({ title: "등록 토큰 테스트 발송 완료", description: `messageId: ${result.messageId}` });
      form.resetFields();
      setConfirmation(null);
      setUncertain(null);
    } catch (error) {
      if (requestGeneration !== generation.current) return;
      const problem = parseProblemDetail(error);
      if (problem?.type === FCM_TOKEN_NOT_FOUND_PROBLEM_TYPE) {
        // 확인한 뒤 토큰이 비활성화됐거나 다른 유저의 기기가 되어 서버가 아무것도 만들지 않았다. 같은 대상으로 다시
        // 보내지 않도록 확인을 닫고, 발송 훅이 다시 불러오는 등록 기기 목록에서 대상을 고르게 한다. 메시지 초안은 유지한다.
        setConfirmation(null);
        notification.error({ title: "등록 토큰 테스트 발송 실패", description: <><div>{problem.detail}</div>
          <div>인앱 알림도 저장하지 않았습니다. 등록 기기 목록을 다시 불러오니 발송 대상을 다시 확인하세요.</div></> });
        return;
      }
      if (problem?.type === FCM_FAILED_PROBLEM_TYPE) {
        // 인앱 알림은 이미 저장됐고 푸시만 실패했다. 확인 창을 닫아 중복 저장을 알고 다시 확인한 뒤에만 재발송하게 한다.
        setConfirmation(null);
        notification.error({ title: "등록 토큰 테스트 푸시 발송 실패", description: <><div>{problem.detail}</div>
          <div>인앱 알림은 이미 저장됐으므로 다시 보내면 같은 인앱 알림이 하나 더 저장됩니다.</div></> });
        return;
      }
      if (isOutcomeUnknown(error)) {
        // 4xx는 저장 전에 거절된 요청이다. 서버 오류나 응답 유실이면 인앱 알림이 이미 저장됐을 수 있으므로
        // 확인을 닫고 안내를 남겨 알림 목록을 확인한 뒤에만 다시 보내게 한다.
        setConfirmation(null);
        setUncertain({ userId: confirmation.userId, tokenId: confirmation.token.fcmTokenId, detail: problem?.detail ?? "응답을 받지 못했습니다." });
        return;
      }
      notification.error({ title: "등록 토큰 테스트 발송 실패", description: problem?.detail ?? "요청을 처리하지 못했습니다." });
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return <Card title="등록 기기 테스트 발송" size="small">
    <div className={styles.workspace}>
      <section aria-label="발송 대상 선택">
        <Typography.Title level={2} style={{ fontSize: 16, marginTop: 0 }}>1. 유저와 등록 기기 선택</Typography.Title>
        <Form layout="vertical" name="fcm-target">
          <Form.Item label="유저" className="admin-entity-lookup"><UserLookupSelect aria-label="유저" value={selection.userId} onChange={selectUser} disabled={locked} /></Form.Item>
          <Form.Item label="등록 기기" className="admin-entity-lookup"><Select<number> aria-label="등록 기기" value={selection.tokenId} onChange={selectToken} allowClear virtual={false}
            disabled={locked || selection.userId === undefined || tokens.isError} loading={tokens.isFetching}
            placeholder={selection.userId === undefined ? "먼저 유저를 선택하세요" : "등록 기기를 선택하세요"}
            style={{ width: "100%" }} options={registered.map((token) => ({ value: token.fcmTokenId,
              label: `${token.platform === "ANDROID" ? "Android" : "iOS"} · 토큰 #${token.fcmTokenId} · 최근 ${formatDateTime(token.updatedAt)}` }))} />
          </Form.Item>
        </Form>
        {selection.exactId !== undefined && <div className={styles.scope}>
          <span>토큰 #{selection.exactId}만 조회 중</span>
          <Button onClick={showAllTokens} disabled={locked}>전체 등록 기기 보기</Button>
        </div>}
        {tokens.isError && <Alert type="error" showIcon title="등록 기기를 불러오지 못했습니다." action={<Button onClick={() => void tokens.refetch()} disabled={locked}>다시 조회</Button>} />}
        {selection.userId !== undefined && tokens.isSuccess && !tokens.isFetching && registered.length === 0 && <Alert type="info" showIcon title={selection.exactId === undefined ? "이 유저의 활성 등록 기기가 없습니다." : "선택한 유저에게 등록된 토큰 ID가 아닙니다."} />}
        {selection.exactId === undefined && (tokens.data?.totalElements ?? 0) > PAGE_SIZE && <Pagination className={styles.devicePagination} current={selection.page} pageSize={PAGE_SIZE} total={tokens.data!.totalElements}
          size="small" showSizeChanger={false} disabled={locked}
          locale={{ prev_page: "등록 기기 이전 페이지", next_page: "등록 기기 다음 페이지" }}
          itemRender={(_page, type, node) => (type === "prev" || type === "next") && isValidElement<{ "aria-label"?: string }>(node)
            ? cloneElement(node, { "aria-label": type === "prev" ? "등록 기기 이전 페이지" : "등록 기기 다음 페이지" }) : node} onChange={(page) => { setSelection({ ...selection, page, tokenId: undefined }); writeTarget(selection.userId); }} />}
        <Form form={idForm} name="fcm-token-id-lookup" layout="vertical" onFinish={findToken} disabled={locked || selection.userId === undefined}>
          <FilterMore label="토큰 ID 직접 조회">
            {/* 입력한 원문을 그대로 검증한다. 숫자 입력 컴포넌트는 11.6을 12로 바꿔 다른 토큰을 조회하게 한다. */}
            <Form.Item name="fcmTokenId" label="FCM 토큰 ID" rules={[{ required: true, message: "토큰 ID를 입력하세요." }, integerTextRule(1, Number.MAX_SAFE_INTEGER, "1 이상의 정수 ID를 입력하세요.")]}><Input inputMode="numeric" autoComplete="off" /></Form.Item>
            <FilterActions><Space wrap><Button htmlType="submit">이 유저의 토큰 확인</Button><Button onClick={showAllTokens}>전체 등록 기기</Button></Space></FilterActions>
          </FilterMore>
        </Form>
        {target && <div className={styles.target} aria-label="선택한 발송 대상"><EntityCell primary={`${target.platform === "ANDROID" ? "Android" : "iOS"} · 토큰 #${target.fcmTokenId}`}
          secondary={`유저 #${target.userId}`} meta={`등록 ${formatDateTime(target.createdAt)} · 최근 수정 ${formatDateTime(target.updatedAt)}`}>
          <div className={styles.token}>기기 토큰 {target.value}</div>
        </EntityCell></div>}
      </section>
      <section aria-label="테스트 메시지 작성">
        <Typography.Title level={2} style={{ fontSize: 16, marginTop: 0 }}>2. 메시지 작성·확인</Typography.Title>
        {uncertainDetail !== null && <Alert type="warning" showIcon style={{ marginBottom: 16 }} title="발송 결과를 확인하지 못했습니다."
          description={<><div>{uncertainDetail}</div><div>{MAYBE_SAVED_GUIDANCE}</div></>} />}
        <Form name="fcm-token-send" form={form} layout="vertical" onFinish={prepareSend} disabled={locked} scrollToFirstError={{ focus: true }}>
          <Form.Item label="제목" name="title" rules={[{ required: true, whitespace: true, message: "제목을 입력하세요." }, maxTextLengthRule]}><Input placeholder="테스트 알림" /></Form.Item>
          <Form.Item label="내용" name="body" rules={[{ required: true, whitespace: true, message: "내용을 입력하세요." }, maxTextLengthRule]}><Input.TextArea rows={3} placeholder="테스트 메시지입니다." /></Form.Item>
          <Tooltip title={sendDisabledReason}>
            {/* 비활성 버튼은 포인터 이벤트를 받지 않으므로 감싼 요소에서 툴팁을 연다. */}
            <span className={styles.submitTrigger}>
              <Button type="primary" htmlType="submit" loading={locked} disabled={locked || !verified}
                aria-describedby={sendDisabledReason ? sendReasonId : undefined}>발송 내용 확인</Button>
              {sendDisabledReason && <span id={sendReasonId} className="admin-visually-hidden">{sendDisabledReason}</span>}
            </span>
          </Tooltip>
        </Form>
      </section>
    </div>
    <Modal title="선택한 등록 기기로 발송할까요?" open={confirmation !== null} onOk={() => void confirmSend()} onCancel={() => { if (!locked && !busy.current) setConfirmation(null); }}
      okText={uncertainDetail === null ? "발송" : "다시 발송"} cancelText="취소" confirmLoading={locked} cancelButtonProps={{ disabled: locked, autoFocus: true }}
      okButtonProps={{ disabled: locked || !verified, "aria-label": uncertainDetail === null ? "발송" : "다시 발송" }}
      closable={!locked} keyboard={!locked} mask={{ closable: !locked }}>
      {confirmation && <>{uncertainDetail !== null && <Alert type="warning" showIcon style={{ marginBottom: 16 }} title="이전 발송 결과를 확인하지 못했습니다."
        description={MAYBE_SAVED_GUIDANCE} />}
        <Typography.Paragraph>유저 #{confirmation.userId} · {confirmation.token.platform === "ANDROID" ? "Android" : "iOS"} · 토큰 #{confirmation.token.fcmTokenId}</Typography.Paragraph>
        <Typography.Paragraph strong>{confirmation.values.title}</Typography.Paragraph><Typography.Paragraph style={{ whiteSpace: "pre-wrap" }}>{confirmation.values.body}</Typography.Paragraph>
        <Typography.Paragraph type="secondary">CUSTOM 인앱 알림으로도 저장됩니다.</Typography.Paragraph></>}
    </Modal>
  </Card>;
}
