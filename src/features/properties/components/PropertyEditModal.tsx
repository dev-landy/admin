"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useUnsavedChanges } from "@/components/NavigationGuard";
import { Alert, App, Checkbox, Form, Input, Modal } from "antd";
import type { ModalProps } from "antd";
import { CanceledError } from "axios";

import { parseProblemDetail } from "@/lib/api/problem";
import { PropertyIdentity } from "./PropertyIdentity";
import { PropertyEditCheckError, samePropertyAddress, useUpdateProperty } from "../hooks";
import type { PropertyInfo, PropertySummary, UpdatePropertyRequest } from "../types";

/** 수정할 건물이다. 저장 직전에 다시 읽을 소유 유저를 함께 받는다. */
type EditableProperty = Pick<PropertySummary, "propertyId" | "userId" | "name" | "address">;
type Props = {
  property: EditableProperty | null;
  onClose: () => void;
  afterClose?: () => void;
  focusable?: ModalProps["focusable"];
};

function editSession(property: EditableProperty | null, generation: number) {
  return {
    open: property !== null,
    propertyId: property?.propertyId,
    generation,
    initialValues: property ? { name: property.name, address: property.address, clearAddress: false } : undefined,
  };
}

export function PropertyEditModal(props: Props) {
  const [session, setSession] = useState(() => editSession(props.property, 0));
  if (props.property && (!session.open || session.propertyId !== props.property.propertyId)) {
    setSession(editSession(props.property, session.generation + 1));
  } else if (!props.property && session.open) {
    setSession({ ...session, open: false });
  }
  // 닫히는 창은 마운트된 채로 둔다. 새 편집을 시작할 때만 Form 인스턴스를 바꾸므로
  // 이전 초안이 다른 건물의 값이 되지 않는다.
  return <PropertyEditSession key={session.generation} {...props} initialValues={session.initialValues} />;
}

function PropertyEditSession({ property, onClose, afterClose, focusable, initialValues }: Props & { initialValues?: UpdatePropertyRequest }) {
  const [form] = Form.useForm<UpdatePropertyRequest>();
  const { notification, modal } = App.useApp();
  const { mutate: update, isPending } = useUpdateProperty();
  // 창이 보여 주는 서버 값이다. 저장하려다 창을 연 뒤 바뀐 것을 확인하면 다시 읽은 최신 값으로 바꾼다.
  const [shown, setShown] = useState<PropertyInfo | undefined>(initialValues && { name: initialValues.name, address: initialValues.address });
  const [changedAfterOpen, setChangedAfterOpen] = useState(false);
  const closeConfirmation = useRef<{ destroy: () => void } | null>(null);
  useEffect(() => () => { closeConfirmation.current?.destroy(); }, [property?.propertyId]);
  // 저장을 누른 뒤 수정을 보내기 전에 변경 내용을 버리거나 화면을 떠나면 그 수정은 보내지 않는다.
  const saving = useRef<{ discarded: boolean } | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const clearAddress = Form.useWatch("clearAddress", form);

  const hasUnsavedInput = useCallback(() => {
    if (!property || !shown || !form.isFieldsTouched()) return false;
    const values = form.getFieldsValue();
    return values.name?.trim() !== shown.name.trim() || Boolean(values.clearAddress) || !samePropertyAddress(values.address, shown.address);
  }, [form, property, shown]);
  // 변경 내용을 버리면 창을 닫는다. 저장하는 중이면 아직 보내지 않은 수정은 멈추고, 응답을 받은 뒤에 닫는다. 먼저 닫으면
  // 다른 건물의 수정 창을 열어 이 창이 바뀔 수 있고, 그러면 이미 보낸 수정의 결과를 알리지 못한다. 창의 버리기 확인과 화면
  // 이동 승인이 함께 쓴다.
  const discard = useCallback(() => {
    if (saving.current) saving.current.discarded = true;
    else onClose();
  }, [onClose]);
  const clearUnsavedChanges = useUnsavedChanges(false, hasUnsavedInput, discard);

  function handleClose() {
    if (isPending) return;
    if (!hasUnsavedInput()) { onClose(); return; }
    closeConfirmation.current?.destroy();
    closeConfirmation.current = modal.confirm({
      title: "수정 중인 내용을 버릴까요?",
      content: "저장하지 않은 건물 정보가 사라집니다.",
      okText: "변경 내용 버리기", cancelText: "계속 수정", okButtonProps: { danger: true },
      onOk: () => { clearUnsavedChanges(); discard(); },
    });
  }

  function maxCodePoints(_rule: unknown, value?: string | null) {
    return Array.from(value ?? "").length > 255
      ? Promise.reject(new Error("255자 이하로 입력해 주세요."))
      : Promise.resolve();
  }

  function handleSubmit(values: UpdatePropertyRequest) {
    if (!property || !shown || isPending) return;
    const attempt = { discarded: false };
    saving.current = attempt;
    setChangedAfterOpen(false);
    const name = values.name.trim();
    // 바꾸지 않은 주소는 보내지 않아 서버 값을 그대로 둔다. 비운 주소도 기존 주소를 유지한다.
    const body: UpdatePropertyRequest = values.clearAddress
      ? { name, clearAddress: true }
      : { name, address: samePropertyAddress(values.address, shown.address) ? null : values.address?.trim() || null };
    update(
      { propertyId: property.propertyId, userId: property.userId, shown, body, isCurrent: () => mounted.current && !attempt.discarded },
      {
        onSuccess: () => {
          notification.success({ title: "건물 정보가 수정되었습니다." });
          clearUnsavedChanges();
          onClose();
        },
        onError: (error) => {
          // 버려서 보내지 않은 수정은 알리지 않는다. 이미 보낸 수정은 응답을 잃었으면 반영됐을 수 있어 버린 뒤에도 실패를 알린다.
          if (attempt.discarded && (error instanceof CanceledError || error instanceof PropertyEditCheckError)) return;
          if (error instanceof PropertyEditCheckError) {
            handleCheckFailure(error, shown);
            return;
          }
          const problem = parseProblemDetail(error);
          notification.error({ title: "수정 실패", description: problem?.detail });
        },
        onSettled: (_result, error) => {
          if (saving.current === attempt) saving.current = null;
          // 버린 수정은 결과를 받은 뒤에 닫는다. 성공했으면 위에서 이미 닫았다.
          if (attempt.discarded && error) onClose();
        },
      },
    );
  }

  // 창을 연 뒤 바뀐 건물이면 보여 주는 값을 최신 값으로 바꾸고, 관리자가 고치지 않은 항목도 최신 값으로 채운다.
  // 고친 항목은 그대로 두고 경고로 알려 다시 저장하기 전에 최신 값과 비교하게 한다.
  function handleCheckFailure(error: PropertyEditCheckError, checked: PropertyInfo) {
    if (error.lookupError !== undefined) {
      notification.error({ title: "건물 정보를 확인하지 못해 저장하지 않았습니다.", description: parseProblemDetail(error.lookupError)?.detail });
      return;
    }
    const latest = error.latest;
    if (!latest) {
      notification.error({ title: "건물을 찾을 수 없어 저장하지 않았습니다.", description: "삭제된 건물일 수 있으니 목록을 다시 확인해 주세요." });
      return;
    }
    const values = form.getFieldsValue();
    form.setFieldsValue({
      ...(values.name?.trim() === checked.name.trim() ? { name: latest.name } : {}),
      // 주소 삭제를 선택한 동안에도 고치지 않은 주소 칸은 최신 값으로 바꿔, 선택을 해제했을 때 이전 주소를 보내지 않는다.
      ...(samePropertyAddress(values.address, checked.address) ? { address: latest.address ?? undefined } : {}),
    });
    setShown({ name: latest.name, address: latest.address });
    setChangedAfterOpen(true);
  }

  return (
    <Modal
      title={`건물 수정${property ? ` · ${shown?.name ?? property.name}` : ""}`}
      open={property !== null}
      okText="저장"
      cancelText="취소"
      confirmLoading={isPending}
      cancelButtonProps={{ disabled: isPending }}
      closable={!isPending}
      mask={{ closable: !isPending }}
      keyboard={!isPending}
      onCancel={handleClose}
      afterClose={afterClose}
      focusable={focusable}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      {property && shown && <div className="admin-context-panel" style={{ marginBottom: 20 }}><PropertyIdentity property={{ propertyId: property.propertyId, ...shown }} /></div>}
      {changedAfterOpen && <Alert type="warning" showIcon style={{ marginBottom: 20 }} title="건물 정보가 바뀌어 저장하지 않았습니다."
        description="이 창을 연 뒤 다른 화면에서 건물 정보가 바뀌었습니다. 고치지 않은 항목은 최신 값으로 바꿨으니 확인한 뒤 다시 저장해 주세요." />}
      <Form form={form} initialValues={initialValues} layout="vertical" onFinish={handleSubmit} scrollToFirstError={{ focus: true }} preserve={false} disabled={isPending}>
        <Form.Item label="건물명" name="name" rules={[{ required: true, whitespace: true, message: "건물명을 입력하세요." }, { validator: maxCodePoints }]}>
          <Input />
        </Form.Item>
        <Form.Item label="주소" name="address" dependencies={["clearAddress"]}
          rules={[{ validator: (rule, value) => clearAddress ? Promise.resolve() : maxCodePoints(rule, value) }]}>
          <Input disabled={isPending || clearAddress} placeholder="비우면 기존 주소 유지" />
        </Form.Item>
        <Form.Item name="clearAddress" valuePropName="checked">
          <Checkbox>주소 삭제</Checkbox>
        </Form.Item>
      </Form>
    </Modal>
  );
}
