"use client";

import { type Ref, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { Alert, Button, Form, Input, Modal, Select, Space, Tag, Typography } from "antd";
import type { RefSelectProps } from "antd";
import { PlusOutlined } from "@ant-design/icons";

import { isActiveProperty, useUserProperties } from "@/features/properties/hooks";
import type { UserPropertySummary } from "@/features/properties/types";
import { parseProblemDetail } from "@/lib/api/problem";
import type { ContractPropertyValues, RegisterContractDocumentRequest } from "../types";
import styles from "./ContractDocumentReview.module.css";
import { useUnsavedChanges } from "@/components/NavigationGuard";

const { Text } = Typography;
const NEW_PROPERTY = "new-property";
// 서버는 건물 수정을 이름·주소 전체 교체로 처리한다. 수정 내용은 관리자가 보고 고친 서버 값(base)과 함께 둬야
// 그 뒤 다시 받은 서버 값이 다를 때 바뀐 주소를 이전 화면 값으로 덮어쓰지 않는다.
type PropertyDraft = { values: ContractPropertyValues; base: ContractPropertyValues };
export type ContractPropertySelection =
  | { kind: "existing"; propertyId: number; update?: PropertyDraft }
  | { kind: "new"; newProperty: ContractPropertyValues };

export function toContractPropertyRequest(selection: ContractPropertySelection, originalPropertyId: number): Pick<RegisterContractDocumentRequest, "propertyId" | "propertyUpdate" | "newProperty"> {
  if (selection.kind === "new") return { newProperty: selection.newProperty };
  if (selection.update) return { propertyId: selection.propertyId, propertyUpdate: selection.update.values };
  return selection.propertyId === originalPropertyId ? {} : { propertyId: selection.propertyId };
}

/** 건물 수정은 다시 읽은 건물 목록의 값이 관리자가 보고 고친 서버 값과 같을 때만 보낼 수 있다. */
export function isPropertyUpdateCurrent(selection: ContractPropertySelection, properties: readonly UserPropertySummary[]) {
  if (selection.kind !== "existing" || !selection.update) return true;
  const latest = properties.find((property) => property.propertyId === selection.propertyId && isActiveProperty(property));
  return latest !== undefined && sameProperty(normalizeProperty(latest), selection.update.base);
}

// 입력은 앞뒤 공백을 지우고 빈 주소를 null로 저장한다. 서버 값도 같은 방식으로 맞춰 비교해야
// 생략된 주소나 앞뒤 공백 차이만 있는 건물을 바뀐 것으로 보지 않는다.
function normalizeProperty(values: { name: string; address?: string | null }): ContractPropertyValues {
  return { name: values.name.trim(), address: values.address?.trim() || null };
}

function sameProperty(left: ContractPropertyValues, right: ContractPropertyValues) {
  return left.name === right.name && left.address === right.address;
}

type PropertyModal = {
  kind: "edit" | "new";
  initialValues: ContractPropertyValues;
  base?: ContractPropertyValues;
  revision: number;
  outdated: boolean;
};

function maxCodePoints(label: string) {
  return (_rule: unknown, value?: string | null) => Array.from(value ?? "").length > 255
    ? Promise.reject(new Error(`${label} 입력은 255자 이하로 입력해 주세요.`)) : Promise.resolve();
}

function PropertyDraftForm({ initialValues, onFinish, disabled, submitRef }: {
  initialValues: ContractPropertyValues;
  onFinish: (values: ContractPropertyValues) => void;
  disabled: boolean;
  submitRef: Ref<{ submit: () => void }>;
}) {
  const [form] = Form.useForm<ContractPropertyValues>();
  const formId = useId();
  const hasUnsavedInput = useCallback(() => {
    const values = form.getFieldsValue(true);
    return (values.name ?? "") !== (initialValues.name ?? "") || (values.address ?? "") !== (initialValues.address ?? "");
  }, [form, initialValues]);
  useUnsavedChanges(false, hasUnsavedInput);
  useImperativeHandle(submitRef, () => ({ submit: () => form.submit() }), [form]);
  return <Form name={`contract-property-${formId}`} form={form} layout="vertical" initialValues={initialValues} onFinish={onFinish} preserve={false} disabled={disabled} style={{ width: "100%" }}>
    <Form.Item label="건물명" name="name" rules={[{ required: true, whitespace: true, message: "건물명을 입력해 주세요." }, { validator: maxCodePoints("건물명") }]}>
      <Input aria-label="건물명" placeholder="예: 랜디빌라" />
    </Form.Item>
    <Form.Item label="주소 (선택)" name="address" rules={[{ validator: maxCodePoints("주소") }]}>
      <Input aria-label="주소 (선택)" placeholder="계약서에 기재된 주소" />
    </Form.Item>
  </Form>;
}

export function ContractDocumentPropertyField({ userId, value, onChange, onAvailabilityChange, onDirtyChange, disabled }: {
  userId: number;
  value: ContractPropertySelection;
  onChange: (value: ContractPropertySelection) => void;
  onAvailabilityChange: (available: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
  disabled: boolean;
}) {
  const query = useUserProperties(userId);
  // 삭제된 건물은 고르거나 고쳐 등록할 수 없다. 서버도 삭제된 건물로 등록하면 404로 거절한다.
  const properties = (query.data?.properties ?? []).filter(isActiveProperty);
  const original = value.kind === "existing" ? properties.find((property) => property.propertyId === value.propertyId) : undefined;
  const latest = original && normalizeProperty(original);
  const building = value.kind === "new" ? value.newProperty : value.update?.values ?? original;
  const [drafts, setDrafts] = useState<Partial<Record<number, PropertyDraft>>>({});
  const draft = value.kind === "existing" ? value.update : undefined;
  const draftOutdated = !!draft && !!latest && !sameProperty(draft.base, latest);
  const selectable = query.isSuccess && (value.kind === "new" || !!original);
  const available = selectable && !draftOutdated;
  const [newDraft, setNewDraft] = useState<ContractPropertyValues>();
  const lastExistingId = useRef(value.kind === "existing" ? value.propertyId : undefined);
  const [modal, setModal] = useState<PropertyModal>();
  const [menuOpen, setMenuOpen] = useState(false);
  const propertyFormRef = useRef<{ submit: () => void }>(null);
  const selectRef = useRef<RefSelectProps>(null);
  const addButtonRef = useRef<HTMLAnchorElement | HTMLButtonElement>(null);
  const selectId = useId();
  // 고치기로 한 건물이 목록에서 사라졌으면 함께 저장할 수 없으므로 수정 예정으로 표시하지 않는다.
  const pending = value.kind === "new" || (!!value.update && !!original);

  useEffect(() => { onAvailabilityChange(available); }, [available, onAvailabilityChange]);
  useEffect(() => { onDirtyChange?.(!!newDraft || Object.values(drafts).some(Boolean)); }, [newDraft, drafts, onDirtyChange]);

  function selectBuilding(selected: number | typeof NEW_PROPERTY) {
    if (disabled) return;
    if (selected === NEW_PROPERTY && newDraft) onChange({ kind: "new", newProperty: newDraft });
    else if (typeof selected === "number" && properties.some((property) => property.propertyId === selected)) {
      lastExistingId.current = selected;
      onChange({ kind: "existing", propertyId: selected, update: drafts[selected] });
    }
    setMenuOpen(false);
  }

  function openEdit() {
    if (disabled) return;
    // 열 때 본 서버 값을 기준으로 고정한다. 편집하는 동안 건물 목록을 다시 받아도 바꾸지 않은 값을 수정으로 보지 않는다.
    // 최신 정보와 달라진 수정 예정 내용은 최신 정보에서 다시 시작한다.
    const source = draftOutdated ? original : building;
    setModal({
      kind: "edit", initialValues: { name: source?.name ?? "", address: source?.address ?? "" },
      base: value.kind === "existing" ? latest : undefined, revision: 0, outdated: false,
    });
  }

  function reloadLatest() {
    if (disabled || !modal || !original || !latest) return;
    setModal({
      kind: "edit", initialValues: { name: original.name, address: original.address ?? "" },
      base: latest, revision: modal.revision + 1, outdated: false,
    });
  }

  function applyBuilding(values: ContractPropertyValues) {
    if (disabled || !modal) return;
    const next = normalizeProperty(values);
    if (modal.kind === "new" || value.kind === "new") {
      setNewDraft(next);
      onChange({ kind: "new", newProperty: next });
    } else if (modal.base && sameProperty(next, modal.base)) {
      setDrafts((previous) => ({ ...previous, [value.propertyId]: undefined }));
      onChange({ kind: "existing", propertyId: value.propertyId });
    } else if (!modal.base || !latest || !sameProperty(modal.base, latest)) {
      setModal({ ...modal, outdated: true });
      return;
    } else {
      const update = { values: next, base: latest };
      setDrafts((previous) => ({ ...previous, [value.propertyId]: update }));
      onChange({ kind: "existing", propertyId: value.propertyId, update });
    }
    setModal(undefined);
  }

  function undoBuilding() {
    if (disabled) return;
    if (value.kind === "new") {
      setNewDraft(undefined);
      if (lastExistingId.current !== undefined) onChange({ kind: "existing", propertyId: lastExistingId.current, update: drafts[lastExistingId.current] });
    } else {
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[value.propertyId];
        return next;
      });
      onChange({ kind: "existing", propertyId: value.propertyId });
    }
  }

  return <>
    <div className={styles.buildingRow} onKeyDownCapture={(event) => {
      if (event.key === "Tab" && !event.shiftKey && menuOpen && addButtonRef.current
        && event.target instanceof HTMLElement && event.target.getAttribute("role") === "combobox") {
        event.preventDefault();
        event.stopPropagation();
        addButtonRef.current.focus();
      }
    }}>
      <label className={styles.buildingLabel} htmlFor={selectId}>건물<span className={styles.requiredMark} aria-hidden="true"> *</span></label>
      <Select<number | typeof NEW_PROPERTY> ref={selectRef} id={selectId} aria-label="등록할 건물" aria-required="true"
        className={styles.buildingSelect} placeholder="건물을 선택해 주세요."
        value={value.kind === "new" ? NEW_PROPERTY : original ? value.propertyId : undefined}
        loading={query.isPending} disabled={disabled || query.isPending || query.isError}
        open={menuOpen} onOpenChange={setMenuOpen} onChange={selectBuilding}
        options={[
          ...properties.map((property) => ({ value: property.propertyId, label: drafts[property.propertyId]?.values.name ?? property.name })),
          ...(newDraft ? [{ value: NEW_PROPERTY, label: `${newDraft.name} (추가 예정)` }] : []),
        ]}
        popupRender={(menu) => <div>{menu}<div className={styles.addBuildingMenu}>
          <Button ref={addButtonRef} type="link" block icon={<PlusOutlined />} aria-label="새 건물 추가" disabled={disabled}
            style={{ justifyContent: "flex-start" }} onMouseDown={(event) => event.preventDefault()}
            onClick={() => { setMenuOpen(false); setModal({ kind: "new", initialValues: { name: "", address: "" }, revision: 0, outdated: false }); }}
            onKeyDown={(event) => { if (event.key === "Escape") { setMenuOpen(false); selectRef.current?.focus(); } }}>
            새 건물 추가
          </Button>
        </div></div>} />
      <Button disabled={disabled || !building || !selectable} onClick={openEdit}>정보 수정</Button>
    </div>
    {query.isError && <Alert style={{ marginTop: 8 }} type="error" showIcon title="건물 정보를 불러오지 못했습니다."
      description={parseProblemDetail(query.error)?.detail}
      action={<Button size="small" loading={query.isFetching} disabled={disabled} onClick={() => { void query.refetch(); }}>건물 다시 조회</Button>} />}
    {query.isSuccess && !selectable && <Alert style={{ marginTop: 8 }} type="warning" showIcon title="등록할 건물을 선택하거나 새 건물을 추가해 주세요." />}
    {draftOutdated && <Alert style={{ marginTop: 8 }} type="warning" showIcon title="수정 예정인 건물 정보가 최신 정보와 다릅니다."
      description="계약을 등록하기 전에 정보 수정에서 최신 정보로 다시 입력하거나 되돌려 주세요." />}
    {pending && <div className={styles.pendingBuilding}>
      <Tag color="blue" style={{ marginInlineEnd: 0 }}>{value.kind === "new" ? "추가 예정" : "수정 예정"}</Tag>
      <Text type="secondary" style={{ fontSize: 12 }}>계약 등록 시 함께 저장</Text>
      <Button type="link" size="small" disabled={disabled} onClick={undoBuilding}>되돌리기</Button>
    </div>}
    <hr className={styles.buildingDivider} />
    <Modal title={modal?.kind === "new" ? "새 건물 추가" : "건물 정보 수정"} open={!!modal} centered width={520}
      okText={modal?.kind === "new" ? "추가하고 선택" : "변경 내용 적용"} cancelText="취소"
      okButtonProps={{ disabled }} cancelButtonProps={{ disabled }} keyboard={!disabled} mask={{ closable: !disabled }}
      onOk={() => propertyFormRef.current?.submit()} onCancel={() => { if (!disabled) setModal(undefined); }} destroyOnHidden
      afterClose={() => selectRef.current?.focus()}
    >
      <Space orientation="vertical" size={20} style={{ width: "100%", marginTop: 12 }}>
        {modal?.outdated && <Alert type="warning" showIcon title="편집하는 동안 건물 정보가 바뀌었습니다."
          description="입력한 내용으로 바꾸면 새로 바뀐 정보를 덮어씁니다. 최신 정보로 다시 입력해 주세요."
          action={<Button size="small" disabled={disabled || !original} onClick={reloadLatest}>최신 정보로 다시 입력</Button>} />}
        {modal && <PropertyDraftForm key={modal.revision} submitRef={propertyFormRef} disabled={disabled} onFinish={applyBuilding}
          initialValues={modal.initialValues} />}
        {modal?.kind === "edit" && value.kind === "existing" && <Alert type="info" showIcon title="수정된 건물 이름과 주소는 이 건물의 다른 계약에도 표시됩니다." />}
      </Space>
    </Modal>
  </>;
}
