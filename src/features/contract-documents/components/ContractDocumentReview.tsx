"use client";

import { type ReactNode, type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Flex, Form, Input, Modal, Popconfirm, Select, Space, Spin, Switch, Tag, Tooltip, Typography } from "antd";
import { ArrowLeftOutlined } from "@ant-design/icons";

import {
  type ContractDocumentDecision, useContractDocument, useContractDocumentDraft, useContractDocumentFiles, usePendingContractDocumentDecision,
  useRegisterContractDocument, useRejectContractDocument,
} from "../hooks";
import type { ContractDocument, ContractDocumentRejectionReason, ContractDraftValues, RegisterContractDocumentRequest } from "../types";
import { fetchUserProperties } from "@/features/properties/api";
import { propertyKeys } from "@/features/properties/hooks";
import { fetchTenant } from "@/features/tenants/api";
import {
  TenantInfoFormFields, type TenantInfoFormValues, fromTenantDetail, fromTenantValues,
  isTenantFormComplete, parsePaymentDay, tenantFormSnapshot, toTenantValues, toUpdateTenantRequest,
} from "@/features/tenants/components/TenantInfoForm";
import { tenantKeys, useUpdateTenant } from "@/features/tenants/hooks";
import { useContractOverlapConfirmation } from "@/features/tenants/useContractOverlapConfirmation";
import { RowActions } from "@/components/RowActions";
import { QueryErrorAlert } from "@/components/QueryErrorAlert";
import { isOutcomeUnknown, parseProblemDetail } from "@/lib/api/problem";
import { tenantBillingFieldErrors } from "@/features/tenants/billingValidation";
import { toContractRegistrationValues } from "../registrationValues";
import styles from "./ContractDocumentReview.module.css";
import { ContractDocumentSourcePanel } from "./ContractDocumentSourcePanel";
import { ContractDocumentSourceImage } from "./ContractDocumentSourceImage";
import { ContractDocumentActions } from "./ContractDocumentActions";
import {
  ContractDocumentPropertyField, isPropertyUpdateCurrent, toContractPropertyRequest, type ContractPropertySelection,
} from "./ContractDocumentPropertyField";
import { useNavigationGuard, useUnsavedChanges } from "@/components/NavigationGuard";
import { ContractDocumentCompletion } from "./ContractDocumentCompletion";

const { Text, Title } = Typography;
const REJECTION_OPTIONS = [
  { value: "", label: "반려 사유 선택" },
  { value: "UNREADABLE", label: "내용을 읽을 수 없음" },
  { value: "NOT_A_CONTRACT", label: "계약서가 아님" },
  { value: "EXPIRED", label: "만료된 계약서" },
  { value: "DUPLICATE", label: "중복 제출" },
];
const REJECTION_NOTIFICATION_DEFAULTS: Record<ContractDocumentRejectionReason, boolean> = {
  UNREADABLE: true,
  NOT_A_CONTRACT: true,
  EXPIRED: true,
  DUPLICATE: false,
};
const REJECTION_MESSAGE_DEFAULTS: Record<ContractDocumentRejectionReason, string> = {
  UNREADABLE: "계약서를 인식할 수 없었어요. 선명한 사진으로 다시 등록해 주세요.",
  NOT_A_CONTRACT: "제출하신 문서가 계약서가 아니에요. 계약서를 촬영해 다시 등록해 주세요.",
  EXPIRED: "계약 기간이 만료된 계약서예요. 현재 유효한 계약서를 다시 등록해 주세요.",
  DUPLICATE: "",
};
const EMPTY_FORM: TenantInfoFormValues = {
  contractType: "ROOM", parkingEnabled: false, basement: false, billingTiming: "PREPAID", rentChargeFrequency: "MONTHLY",
};

function errorMessage(error: unknown, fallback: string) {
  return parseProblemDetail(error)?.detail ?? fallback;
}

/** 다시 읽은 건물 정보로 건물 수정을 확인하지 못해 등록 요청을 보내지 않았다. 조회에 실패했으면 그 오류를 담는다. */
class PropertyUpdateCheckError extends Error {
  constructor(readonly lookupError?: unknown) {
    super("건물 정보를 확인하지 못해 등록하지 않았습니다.");
  }
}

/** 조회 오류 안내의 설명이다. 서버 설명을 먼저 보여 주고 화면 안내를 다음 줄에 붙인다. */
function loadErrorDescription(error: unknown, guidance?: string) {
  const detail = parseProblemDetail(error)?.detail;
  if (!guidance) return detail;
  return <>{detail && <div>{detail}</div>}<div>{guidance}</div></>;
}

function ContractDocumentEditor({ document, initialValues, onCompleted, actionBarRef }: {
  document: ContractDocument;
  initialValues: TenantInfoFormValues;
  onCompleted: (status: "REGISTERED" | "REJECTED") => void;
  actionBarRef: RefObject<HTMLDivElement | null>;
}) {
  const { notification } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<TenantInfoFormValues>();
  const [propertySelection, setPropertySelection] = useState<ContractPropertySelection>({ kind: "existing", propertyId: document.propertyId });
  const [propertyAvailable, setPropertyAvailable] = useState(false);
  const [propertyDraftDirty, setPropertyDraftDirty] = useState(false);
  const dateInputs = useRef(new Map<"startDate" | "endDate", HTMLInputElement>());
  const [initialSnapshot, setInitialSnapshot] = useState(() => tenantFormSnapshot(initialValues));
  const [rejectionReason, setRejectionReason] = useState<ContractDocumentRejectionReason>();
  const [rejectionNotifyUser, setRejectionNotifyUser] = useState(true);
  const [rejectionNotificationOverridden, setRejectionNotificationOverridden] = useState(false);
  const [rejectionMessage, setRejectionMessage] = useState("");
  const rejectionMessageId = useId();
  const rejectionSettingsHintId = useId();
  const [rejectionModalOpen, setRejectionModalOpen] = useState(false);
  const [rejectionError, setRejectionError] = useState<{ type: "warning" | "error"; title: string; description: ReactNode }>();
  const actionInProgress = useRef(false);
  const [savedTenantState, setSavedTenantState] = useState<"idle" | "checking" | "failed">("idle");
  const isPendingReview = document.status === "PENDING_REVIEW";
  const draftQuery = useContractDocumentDraft(document.documentId, isPendingReview);
  const registerMutation = useRegisterContractDocument(document.documentId);
  const rejectMutation = useRejectContractDocument(document.documentId);
  const updateTenantMutation = useUpdateTenant(document.tenantId ?? 0);
  const { submit: submitWithOverlapConfirmation, isSubmitting } = useContractOverlapConfirmation(`${document.documentId}-${document.tenantId ?? "none"}`);
  const watchedValues = Form.useWatch([], form);
  const submitReasonId = useId();
  const canSubmit = isTenantFormComplete(watchedValues) && (!isPendingReview || propertyAvailable);
  const isDirty = tenantFormSnapshot(watchedValues ?? initialValues) !== initialSnapshot;
  const hasUnsavedTenantInput = useCallback(() => {
    // useWatch 값은 바로 다음 클릭보다 늦게 반영될 수 있다. 이동하는 순간 폼 저장소의 값을 직접 읽어
    // 입력 직후 바로 이동해도 작성 중인 내용을 보호한다.
    const values = form.getFieldsValue(true);
    if (tenantFormSnapshot(values) !== initialSnapshot) return true;
    return [...dateInputs.current].some(([field, input]) => {
      if (!input.isConnected) return false;
      const committed = values[field]?.format("YYYYMMDD") ?? "";
      return input.value.replaceAll("-", "").trim() !== committed;
    });
  }, [form, initialSnapshot]);
  const buildingDirty = isPendingReview && (propertyDraftDirty || Object.keys(toContractPropertyRequest(propertySelection, document.propertyId)).length > 0);
  const clearUnsavedChanges = useUnsavedChanges(buildingDirty, hasUnsavedTenantInput);
  const isBusy = isSubmitting || registerMutation.isPending || rejectMutation.isPending || updateTenantMutation.isPending || savedTenantState === "checking";
  const missingTenantFields = [
    watchedValues?.contractType !== "PARKING" && !watchedValues?.room?.trim() ? watchedValues?.contractType === "OTHERS" ? "공간 이름" : "호실" : undefined,
    !watchedValues?.name?.trim() ? "세입자 이름" : undefined,
    !watchedValues?.phone?.trim() ? "연락처" : undefined,
    !watchedValues?.startDate ? "계약 시작일" : undefined,
    !watchedValues?.endDate?.isValid() ? "계약 종료일" : undefined,
    parsePaymentDay(watchedValues?.paymentDay) === undefined ? "납부일" : undefined,
    watchedValues?.billingTiming == null ? "납부 방식" : undefined,
    watchedValues?.rentChargeFrequency == null ? "임대료 납부 유형" : undefined,
  ].filter((label): label is string => label !== undefined);
  const submitDisabledReason = savedTenantState === "failed" ? "저장된 임차인 정보를 다시 확인한 뒤 등록할 수 있습니다."
    : savedTenantState === "checking" ? "저장된 임차인 정보를 확인하는 중입니다."
    : isBusy ? "진행 중인 처리가 끝난 뒤 등록할 수 있습니다."
    : !propertyAvailable ? "등록할 건물을 선택하거나 새 건물 정보를 완성해 주세요."
    : watchedValues?.rentChargeFrequency === "ONE_TIME" && watchedValues.billingTiming === "POSTPAID" ? "계약기간 일시납은 선불로 설정해 주세요."
    : !((watchedValues?.rentManwon ?? 0) >= 0) ? "임대료는 0 이상으로 입력해 주세요."
    : missingTenantFields.length > 0 ? `필요: ${missingTenantFields.join(" · ")}`
    : undefined;

  // PATCH는 본문 없이 성공한다. 생략한 필드를 서버가 유지할 수 있으므로 저장 이후에만 확정값을 다시 읽는다.
  async function syncSavedTenant() {
    setSavedTenantState("checking");
    try {
      const savedTenant = await fetchTenant(document.tenantId!);
      const savedValues = fromTenantDetail(savedTenant);
      form.setFieldsValue(savedValues);
      setInitialSnapshot(tenantFormSnapshot(savedValues));
      queryClient.setQueryData(tenantKeys.detail(savedTenant.tenantId), savedTenant);
      setSavedTenantState("idle");
      return true;
    } catch {
      setSavedTenantState("failed");
      notification.warning({ title: "저장은 완료했지만 저장된 정보를 불러오지 못했습니다.", description: "다시 저장하지 말고 저장된 정보를 재조회해 주세요." });
      return false;
    }
  }

  async function retrySavedTenantLookup() {
    if (actionInProgress.current) return;
    actionInProgress.current = true;
    try { await syncSavedTenant(); } finally { actionInProgress.current = false; }
  }

  // refetch 결과는 initialValues로 자동 재적용하지 않는다. 초안은 관리자 확인 후에만 폼을 바꾼다.
  function applyValues(values: ContractDraftValues) {
    if (actionInProgress.current) return;
    const formValues = fromTenantValues({
      name: null, roomNumber: null, phone: null, rentPrice: null, maintenanceFee: null,
      depositAmount: null, paymentDay: null, startDate: null, endDate: null, ...values,
    });
    form.setFieldsValue(formValues);
  }

  // 건물 수정은 이름·주소 전체 교체다. 보낼 때마다 건물 목록을 다시 읽어 관리자가 보고 고친 서버 값과 같을 때만 보낸다.
  // 다시 조회하던 목록이나 기간 중복 확인창을 연 동안 바뀐 주소를 이전 화면 값으로 덮어쓰지 않는다. 확인 조회는 쿼리
  // 캐시를 거치지 않는다. 다른 화면이 같은 목록 조회를 취소하면 캐시 조회는 이전 값을 돌려줘 확인을 통과시킨다.
  // 확인한 목록은 화면에도 반영하고, 그보다 먼저 시작한 조회가 늦게 끝나 이전 값으로 덮지 않도록 취소한다. 확인하지
  // 못했으면 화면의 목록도 다시 조회해 지금 상태를 보여 준다. 화면을 떠난 뒤 도착한 확인 결과는 다른 화면에서 그 뒤에
  // 고치고 다시 읽은 목록보다 오래됐을 수 있어 같은 목록 캐시를 건드리지 않는다. 다시 읽은 뒤 등록이 처리되기 전의
  // 동시 수정까지 막으려면 서버의 조건부 갱신이 필요해 감수한다. 고치지 않고 고른 기존 건물은 덮어쓸 값이 없어 다시 읽지
  // 않는다. 그사이 삭제된 건물이면 서버가 찾을 수 없다고 거절해 등록되지 않는다.
  async function confirmPropertyUpdate(selection: ContractPropertySelection, isCurrent: () => boolean) {
    if (selection.kind !== "existing" || !selection.update) return;
    const queryKey = propertyKeys.user(document.userId);
    let latest;
    try {
      latest = await fetchUserProperties(document.userId);
    } catch (error) {
      if (isCurrent()) void queryClient.invalidateQueries({ queryKey });
      throw new PropertyUpdateCheckError(error);
    }
    if (!isCurrent()) return;
    await queryClient.cancelQueries({ queryKey });
    if (!isCurrent()) return;
    queryClient.setQueryData(queryKey, latest);
    if (!isPropertyUpdateCurrent(selection, latest.properties)) throw new PropertyUpdateCheckError();
  }

  async function handleSubmit(values: TenantInfoFormValues) {
    if (actionInProgress.current || savedTenantState !== "idle" || (isPendingReview && !propertyAvailable)) return;
    actionInProgress.current = true;
    try {
      if (isPendingReview) {
        const selection = propertySelection;
        const registrationValues: RegisterContractDocumentRequest = {
          ...toContractRegistrationValues(toTenantValues(values)),
          ...toContractPropertyRequest(selection, document.propertyId),
        };
        // 완료는 등록 응답을 받은 즉시 알린다. 응답보다 먼저 끝난 상세 조회가 문서를 등록 완료로 바꿔 이 입력 화면이
        // 사라져도 완료 안내와 다음 검수는 이어진다. 건물을 확인하는 동안 화면을 떠났으면 등록을 보내지 않는다.
        await submitWithOverlapConfirmation(registrationValues, async (request, isCurrent) => {
          await confirmPropertyUpdate(selection, isCurrent);
          if (!isCurrent()) return;
          await registerMutation.mutateAsync(request);
          clearUnsavedChanges();
          onCompleted("REGISTERED");
        }, "등록");
      } else {
        const request = toUpdateTenantRequest(values);
        if (!await submitWithOverlapConfirmation(request, (saved) => updateTenantMutation.mutateAsync(saved), "수정")) return;
        clearUnsavedChanges();
        const synchronized = await syncSavedTenant();
        if (synchronized) notification.success({ title: "임차인 정보가 수정되었습니다." });
      }
    } catch (error) {
      if (error instanceof PropertyUpdateCheckError) {
        notification.warning(error.lookupError === undefined ? {
          title: "건물 정보가 바뀌어 등록하지 않았습니다.",
          description: "정보 수정에서 최신 정보로 다시 입력하거나 되돌린 뒤 등록해 주세요.",
        } : {
          title: "건물 정보를 확인하지 못해 등록하지 않았습니다.",
          description: loadErrorDescription(error.lookupError, "건물 정보를 다시 조회한 뒤 등록해 주세요."),
        });
        return;
      }
      form.setFields(tenantBillingFieldErrors(error));
      if (isOutcomeUnknown(error)) {
        // 응답을 잃은 등록은 서버에서 끝났을 수 있다. 다시 조회한 상세가 등록 완료면 등록된 임차인 화면으로 바뀐다.
        notification.warning({
          title: isPendingReview ? "등록 결과를 확인하지 못했습니다." : "수정 결과를 확인하지 못했습니다.",
          description: <><div>{parseProblemDetail(error)?.detail ?? "응답을 받지 못했습니다."}</div>
            <div>{isPendingReview ? "이미 등록됐을 수 있으니 계약서 상태를 확인한 뒤 다시 시도해 주세요."
              : "이미 저장됐을 수 있으니 화면을 새로 고쳐 저장된 정보를 확인한 뒤 다시 시도해 주세요."}</div></>,
        });
      } else {
        notification.error({ title: "저장 실패", description: errorMessage(error, "입력값과 문서 상태를 확인한 뒤 다시 시도해 주세요.") });
      }
    } finally {
      actionInProgress.current = false;
    }
  }

  async function handleReject() {
    if (!rejectionReason || actionInProgress.current) return;
    actionInProgress.current = true;
    setRejectionError(undefined);
    try {
      const notificationMessage = rejectionNotifyUser ? rejectionMessage.trim() : "";
      await rejectMutation.mutateAsync({ reason: rejectionReason, notifyUser: rejectionNotifyUser,
        ...(notificationMessage ? { notificationMessage } : {}) });
      clearUnsavedChanges();
      setRejectionModalOpen(false);
      onCompleted("REJECTED");
    } catch (error) {
      // 응답을 잃은 반려는 서버에서 끝났을 수 있다. 이미 반려된 문서는 다시 보내도 처음 사유와 알림 설정을 유지하므로
      // 실패로 안내하지 않고 문서 상태부터 확인하게 한다. 다시 조회한 상세가 반려 완료면 반려된 계약서 화면으로 바뀐다.
      setRejectionError(isOutcomeUnknown(error) ? {
        type: "warning", title: "반려 결과를 확인하지 못했습니다.",
        description: <><div>{errorMessage(error, "응답을 받지 못했습니다.")}</div><div>이미 반려됐을 수 있으니 계약서 상태를 확인한 뒤 다시 시도해 주세요.</div></>,
      } : { type: "error", title: "반려 실패", description: errorMessage(error, "문서 상태를 확인한 뒤 다시 시도해 주세요.") });
    } finally {
      actionInProgress.current = false;
    }
  }

  function openRejectionModal() {
    if (actionInProgress.current || isBusy) return;
    setRejectionReason(undefined);
    setRejectionNotifyUser(true);
    setRejectionNotificationOverridden(false);
    setRejectionMessage("");
    setRejectionError(undefined);
    setRejectionModalOpen(true);
  }

  function closeRejectionModal() {
    if (actionInProgress.current || isBusy) return;
    setRejectionModalOpen(false);
    setRejectionReason(undefined);
    setRejectionNotifyUser(true);
    setRejectionNotificationOverridden(false);
    setRejectionMessage("");
    setRejectionError(undefined);
  }

  function selectRejectionReason(reason: ContractDocumentRejectionReason | "") {
    setRejectionReason(reason || undefined);
    setRejectionNotifyUser(reason ? REJECTION_NOTIFICATION_DEFAULTS[reason] : true);
    setRejectionMessage(reason ? REJECTION_MESSAGE_DEFAULTS[reason] : "");
    setRejectionNotificationOverridden(false);
  }

  function changeRejectionNotification(notifyUser: boolean) {
    setRejectionNotifyUser(notifyUser);
    setRejectionNotificationOverridden(true);
  }

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      <Card title={isPendingReview ? "임차인 정보" : "등록된 임차인 수정"}>
        {isPendingReview && <ContractDocumentPropertyField userId={document.userId} value={propertySelection}
          onChange={setPropertySelection} onAvailabilityChange={setPropertyAvailable} onDirtyChange={setPropertyDraftDirty} disabled={isBusy} />}
        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          {savedTenantState === "failed" && <Alert type="warning" showIcon title="저장 완료 · 저장된 정보 조회 실패"
            description="중복 저장을 막기 위해 입력을 잠시 잠갔습니다. 저장된 정보를 다시 확인해 주세요."
            action={<Button onClick={retrySavedTenantLookup}>저장된 정보 다시 조회</Button>} />}
          <Form form={form} layout="vertical" initialValues={initialValues} onFinish={handleSubmit} disabled={isBusy || savedTenantState === "failed"}
            onInputCapture={(event) => {
              const input = event.target;
              if (!(input instanceof HTMLInputElement) || !input.closest(".ant-picker")) return;
              const field = input.closest("[data-tenant-date-field]")?.getAttribute("data-tenant-date-field");
              if (field === "startDate" || field === "endDate") dateInputs.current.set(field, input);
            }}>
            <TenantInfoFormFields form={form} purpose={isPendingReview ? "register" : "update"} contractTypeEditable={isPendingReview} billingTimingEditable={isPendingReview} rentChargeFrequencyEditable={isPendingReview} skipAuxiliaryTabStops />
            {isPendingReview ? <ContractDocumentActions ref={actionBarRef}>
              <RowActions subject="계약서 등록" primary={<Tooltip title={submitDisabledReason}>
                {/* 비활성 버튼은 포인터 이벤트를 받지 않으므로 감싼 요소에서 툴팁을 연다. */}
                <span className={styles.submitWrapper}>
                  <Button type="primary" htmlType="submit" block loading={registerMutation.isPending || updateTenantMutation.isPending}
                    aria-describedby={submitDisabledReason ? submitReasonId : undefined} disabled={isBusy || savedTenantState !== "idle" || !canSubmit}>계약 등록</Button>
                  {submitDisabledReason && <span id={submitReasonId} className="admin-visually-hidden">{submitDisabledReason}</span>}
                </span>
              </Tooltip>} items={[]} />
              <RowActions subject="계약서 반려" primary={<Button danger htmlType="button" disabled={isBusy} onClick={openRejectionModal}>반려</Button>} items={[]} />
            </ContractDocumentActions> : <ContractDocumentActions ref={actionBarRef}>
              <Button type="primary" htmlType="submit" block loading={updateTenantMutation.isPending}
                disabled={isBusy || savedTenantState !== "idle" || !canSubmit || !isDirty}>수정</Button>
            </ContractDocumentActions>}
          </Form>
        </Space>
      </Card>
      {isPendingReview && (draftQuery.data || draftQuery.isError) && <Card title="이전 검수 입력" size="small">
        {draftQuery.isError ? <Alert type="warning" showIcon title="이전 검수 입력을 불러오지 못했습니다."
          description={loadErrorDescription(draftQuery.error, "원본을 확인해 직접 입력할 수 있습니다.")}
          action={<Button size="small" onClick={() => draftQuery.refetch()}>이전 입력 다시 조회</Button>} /> : (
          <Popconfirm title="이전 검수 입력을 불러올까요?" description="현재 입력값을 이전 검수 입력으로 바꿉니다."
            okText="불러오기" cancelText="취소" disabled={isBusy} onConfirm={() => applyValues(draftQuery.data!.values)}>
            <Button disabled={isBusy}>이전 검수 입력 불러오기</Button>
          </Popconfirm>
        )}
      </Card>}
      <Modal title="계약서 반려" open={rejectionModalOpen} onOk={handleReject} onCancel={closeRejectionModal}
        okText="반려 확정" cancelText="취소" confirmLoading={rejectMutation.isPending}
        okButtonProps={{ danger: true, disabled: !rejectionReason || isBusy }} cancelButtonProps={{ disabled: isBusy }}
        closable={!isBusy} mask={{ closable: !isBusy }} keyboard={!isBusy} destroyOnHidden>
        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Form layout="vertical">
            <Form.Item label="반려 사유" htmlFor="contract-rejection-reason" required>
              <Select<ContractDocumentRejectionReason | ""> id="contract-rejection-reason" aria-label="반려 사유" options={REJECTION_OPTIONS}
                value={rejectionReason ?? ""} onChange={selectRejectionReason} disabled={isBusy} style={{ width: "100%" }} />
            </Form.Item>
            {!rejectionReason && <span id={rejectionSettingsHintId} className="admin-visually-hidden">반려 사유를 먼저 선택해 주세요.</span>}
            <Card size="small" className={styles.rejectionSettings} role="group" aria-label="반려 결과 알림 설정"
              aria-disabled={!rejectionReason} aria-describedby={!rejectionReason ? rejectionSettingsHintId : undefined}>
              <Space orientation="vertical" size={8} style={{ width: "100%" }}>
                <Flex align="center" justify="space-between" gap={12}>
                  <Text id="contract-rejection-notification-label">사용자에게 결과 알림 보내기</Text>
                  <Switch aria-labelledby="contract-rejection-notification-label"
                    checkedChildren="켬" unCheckedChildren="끔" checked={rejectionNotifyUser} onChange={changeRejectionNotification}
                    disabled={isBusy || !rejectionReason} />
                </Flex>
                {rejectionReason && <Space size={8}>
                  <Tag>{rejectionNotificationOverridden ? "직접 변경" : "사유 기본값"}</Tag>
                  <Text type="secondary">{REJECTION_NOTIFICATION_DEFAULTS[rejectionReason] ? "기본: 알림 켬" : "기본: 알림 끔"}</Text>
                </Space>}
                <Form.Item label="푸시 메시지" htmlFor={rejectionMessageId} style={{ marginBottom: 0 }}>
                  <Input.TextArea id={rejectionMessageId} value={rejectionMessage} onChange={(event) => setRejectionMessage(event.target.value)}
                    placeholder="예: 계약서 하단이 잘려 있어요. 전체 내용이 보이도록 다시 촬영해 주세요."
                    maxLength={255} showCount styles={{ root: { marginBottom: 22 } }}
                    autoSize={{ minRows: 3, maxRows: 6 }} disabled={isBusy || !rejectionReason || !rejectionNotifyUser} />
                </Form.Item>
              </Space>
            </Card>
          </Form>
          {rejectionError && <Alert type={rejectionError.type} showIcon title={rejectionError.title} description={rejectionError.description} />}
        </Space>
      </Modal>
    </Space>
  );
}

/** 부모가 구독하는 상세 조회의 상태다. 받는 중이거나 다시 받지 못했으면 `refreshing`, 그중 다시 받지 못했으면 `failed`다. */
type DetailRefresh = { refreshing: boolean; failed: boolean };

const WAITING_TITLES: Record<ContractDocumentDecision | "detail", string> = {
  registration: "등록 결과를 확인하는 중입니다.",
  rejection: "반려 결과를 확인하는 중입니다.",
  detail: "최신 계약서 상태를 확인하는 중입니다.",
};

function ContractDocumentForm({ document, pendingDecision, detailRefresh, onCompleted, actionBarRef }: {
  document: ContractDocument;
  pendingDecision: ContractDocumentDecision | undefined;
  detailRefresh: DetailRefresh;
  onCompleted: (status: "REGISTERED" | "REJECTED") => void;
  actionBarRef: RefObject<HTMLDivElement | null>;
}) {
  const isRegistered = document.status === "REGISTERED" && document.tenantId != null;
  // 이 화면을 열 때 응답을 기다리던 등록·반려나 다시 받아야 하는 상세로는 입력을 열지 않는다. 그 결과를 반영한 상세가 오면
  // 폼이 바뀌어 새로 입력한 값이 사라지므로, 응답을 받고 다시 받은 상세로 입력을 연다. 연 뒤에 이 화면에서 보낸 등록·반려와
  // 이후 조회는 입력을 닫지 않는다.
  const [waitingAtOpen, setWaitingAtOpen] = useState<ContractDocumentDecision | "detail" | undefined>(
    pendingDecision ?? (detailRefresh.refreshing ? "detail" : undefined));
  if (waitingAtOpen && !pendingDecision && !detailRefresh.refreshing) setWaitingAtOpen(undefined);
  const [initialTenantValues, setInitialTenantValues] = useState<TenantInfoFormValues | null>(null);
  const tenantQuery = useQuery({
    queryKey: tenantKeys.detail(document.tenantId ?? 0),
    queryFn: () => fetchTenant(document.tenantId!), enabled: isRegistered, refetchOnMount: "always",
  });
  if (waitingAtOpen) {
    // 다시 받는 상세 조회가 실패하면 위의 조회 실패 안내에서 다시 조회해 최신 상태를 받은 뒤 입력을 연다.
    if (!pendingDecision && detailRefresh.failed) {
      return <Alert type="warning" showIcon title="최신 계약서 상태를 확인하지 못해 입력을 열지 않았습니다." description="위에서 다시 조회해 주세요." />;
    }
    return <Alert type="info" showIcon title={WAITING_TITLES[waitingAtOpen]} />;
  }
  if (document.status === "REJECTED") return <Alert type="info" showIcon title="반려된 계약서입니다." />;
  // 등록 응답보다 상세 조회가 먼저 등록 완료를 받아도 응답을 받기 전에는 등록된 임차인 수정 화면을 열지 않는다.
  // 응답을 받으면 완료 안내로 바뀌어 그 사이 고친 내용이 사라진다.
  if (pendingDecision === "registration" && document.status === "REGISTERED") return <Alert type="info" showIcon title={WAITING_TITLES.registration} />;
  // 최초 진입에서는 캐시보다 이번 조회 결과를 기준으로 폼을 만든다. 이후 조회는 편집 중인 폼을 유지한다.
  if (isRegistered && initialTenantValues === null && tenantQuery.isFetchedAfterMount && tenantQuery.isSuccess && !tenantQuery.isFetching) {
    setInitialTenantValues(fromTenantDetail(tenantQuery.data));
  }
  if (isRegistered && initialTenantValues === null && !tenantQuery.isError) return <Spin />;
  if (isRegistered && initialTenantValues === null) return <Alert type="error" showIcon
    title="등록된 임차인 정보를 불러오지 못했습니다." description={loadErrorDescription(tenantQuery.error)}
    action={<Button onClick={() => tenantQuery.refetch()}>다시 조회</Button>} />;
  if (document.status === "REGISTERED" && !isRegistered) return <Alert type="warning" title="연결된 임차인 정보가 없습니다." />;
  const initialValues = initialTenantValues ?? EMPTY_FORM;
  return <ContractDocumentEditor key={`${document.documentId}-${document.status}`} document={document} initialValues={initialValues} onCompleted={onCompleted} actionBarRef={actionBarRef} />;
}

export function ContractDocumentReview({ documentId, onBack, continuation }: {
  documentId: string;
  onBack: () => void;
  continuation?: { returnPath: string; position: number; onNavigate: (path: string) => void };
}) {
  const { notification } = App.useApp();
  const actionBarRef = useRef<HTMLDivElement>(null);
  const { requestNavigation } = useNavigationGuard();
  const [completed, setCompleted] = useState<"REGISTERED" | "REJECTED">();
  // 화면을 떠난 뒤 도착한 등록·반려 응답으로 지금 보는 다른 화면에 완료를 알리거나 목록으로 이동하지 않는다.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  function handleCompleted(status: "REGISTERED" | "REJECTED") {
    if (!mounted.current) return;
    notification.success({ title: status === "REGISTERED" ? "임차인 등록이 완료되었습니다." : "계약서를 반려했습니다." });
    if (continuation) setCompleted(status); else onBack();
  }
  const documentQuery = useContractDocument(documentId);
  const filesQuery = useContractDocumentFiles(documentId);
  const sourceRefreshRef = useRef<{ documentId: string; token: symbol } | null>(null);
  function refreshSource() {
    if (filesQuery.isFetching || sourceRefreshRef.current?.documentId === documentId) return;
    const token = Symbol("source-refresh");
    sourceRefreshRef.current = { documentId, token };
    void filesQuery.refetch().finally(() => {
      if (sourceRefreshRef.current?.token === token) sourceRefreshRef.current = null;
    });
  }
  const document = documentQuery.data;
  // 등록·반려 응답 대기와 상세 조회 상태는 같은 렌더에서 읽어 입력 영역에 넘긴다. 입력 영역이 따로 구독하면 응답을 받은 것을
  // 먼저 보고 아직 바뀌지 않은 조회 상태로 입력을 열 수 있다. 마운트 직후 시작할 조회도 첫 렌더의 fetchStatus에 들어 있고,
  // 다시 받지 못한 상세는 성공할 때까지 isError다.
  const pendingDecision = usePendingContractDocumentDecision(documentId);
  const detailRefresh: DetailRefresh = {
    refreshing: documentQuery.fetchStatus !== "idle" || documentQuery.isError,
    failed: documentQuery.isError && documentQuery.fetchStatus === "idle",
  };
  return <div className={styles.review}>
    <Button className={styles.backButton} aria-label="목록으로" icon={<ArrowLeftOutlined />} onClick={() => requestNavigation(onBack)}>목록으로</Button>
    <Title level={1} style={{ margin: 0, fontSize: 22 }}>{document?.status === "PENDING_REVIEW" || !document ? "계약서 검수" : "계약서 열람"}</Title>
    {documentQuery.isPending ? <Spin /> : !document ? <Alert type="error" showIcon
      title="계약서를 불러오지 못했습니다." description={loadErrorDescription(documentQuery.error)}
      action={<Button onClick={() => documentQuery.refetch()}>다시 조회</Button>} /> : <>
      <Text type="secondary" style={{ overflowWrap: "anywhere" }}>문서 {document.documentId} · 유저 {document.userId} · 제출 건물 {document.propertyId}</Text>
      <QueryErrorAlert error={documentQuery.error} title="최신 계약서 상태를 불러오지 못했습니다." onRetry={documentQuery.refetch} isRetrying={documentQuery.isFetching} hasData />
      <div className={styles.workspace}>
        <ContractDocumentSourcePanel key={document.documentId} pageCount={filesQuery.data?.files.length}
          isLoading={filesQuery.isPending} hasError={filesQuery.isError} isRefreshing={filesQuery.isFetching}
          onRefresh={refreshSource} actionBarRef={actionBarRef}>
          <Space orientation="vertical" size={16} style={{ width: "100%" }}>
            {filesQuery.isPending ? <Spin /> : filesQuery.isError ? <Alert type="error" showIcon title="원본을 불러오지 못했습니다."
              description={loadErrorDescription(filesQuery.error, "보관 기간이나 접근 권한을 확인해 주세요.")} /> :
              <>{filesQuery.data?.files.length === 0 && <Alert type="info" showIcon title="열람할 수 있는 계약서 원본이 없습니다." description="보관 기간이 지났거나 파일이 삭제되었을 수 있습니다." />}{filesQuery.data?.files.map((file) => <ContractDocumentSourceImage
                key={JSON.stringify([file.fileId, file.url, filesQuery.dataUpdatedAt])} file={file}
                isRefreshing={filesQuery.isFetching} onRefresh={refreshSource} />)}</>}
          </Space>
        </ContractDocumentSourcePanel>
        <section className={styles.pane} aria-label="계약서 입력 영역" tabIndex={0}>
          {completed && continuation ? <ContractDocumentCompletion status={completed} documentId={documentId}
            returnPath={continuation.returnPath} position={continuation.position} onNavigate={continuation.onNavigate} onBack={onBack} />
            : <ContractDocumentForm key={`${document.documentId}-${document.tenantId ?? "none"}`} document={document}
              pendingDecision={pendingDecision} detailRefresh={detailRefresh} onCompleted={handleCompleted} actionBarRef={actionBarRef} />}
        </section>
      </div>
    </>}
  </div>;
}
