"use client";

import Link from "next/link";
import { Tag } from "antd";

import { EntityCell } from "@/components/EntityCell";
import { formatManwon } from "@/lib/format/currency";
import { listDetailPath, relatedListPath } from "@/lib/navigation/listReturn";
import { CONTRACT_TYPE_OPTIONS } from "../listFilters";
import { formatRentSchedule } from "../rentChargeFrequency";
import { formatBillingSchedule } from "../billingTiming";
import type { TenantSummary } from "../types";

type TenantRecord = Omit<TenantSummary, "roomNumber" | "dueAlimtalkEnabled"> & {
  // 탈퇴 계정의 보관 임차인은 연결 호실이 없으면 서버가 생략한다.
  roomNumber?: number | string | null;
  // 유저별 임차인 목록은 세입자 알림톡 수신 여부를 보내지 않는다.
  dueAlimtalkEnabled?: boolean;
};

type Props = { tenant: TenantRecord; returnPath: string };

export function TenantIdentityCell({ tenant }: { tenant: TenantRecord }) {
  return <EntityCell primary={tenant.name} secondary={tenant.phone || "전화번호 없음"} meta={`임차인 #${tenant.tenantId}`} />;
}

export function TenantLocationCell({ tenant, returnPath, showOwner = true, showIds = true }: Props & { showOwner?: boolean; showIds?: boolean }) {
  return <EntityCell
    primary={<Link href={relatedListPath("/properties", {
      propertyId: tenant.propertyId, propertyTenantsId: tenant.propertyId,
    }, returnPath)}>{tenant.propertyName ?? `건물 #${tenant.propertyId}`}</Link>}
    secondary={tenant.roomNumber != null && tenant.roomNumber !== "" ? `호실 ${tenant.roomNumber}` : "호실 정보 없음"}
    meta={showOwner ? <div className="admin-cell-stack"><Link href={listDetailPath("/users", tenant.userId, returnPath)}>
      임대인 {tenant.userEmail || `#${tenant.userId}`}
    </Link>{showIds && <span>유저 #{tenant.userId} · 건물 #{tenant.propertyId}</span>}</div> : showIds ? `건물 #${tenant.propertyId}` : undefined}
  />;
}

/** Compact rows keep four task-identifying lines; exact IDs remain in expanded details. */
export function TenantCompactIdentityCell({ tenant, returnPath, showOwner = true }: Props & { showOwner?: boolean }) {
  return <EntityCell primary={tenant.name} secondary={tenant.phone || "전화번호 없음"} meta={<div className="admin-cell-stack">
    <Link href={relatedListPath("/properties", { propertyId: tenant.propertyId, propertyTenantsId: tenant.propertyId }, returnPath)}>
      {tenant.propertyName ?? `건물 #${tenant.propertyId}`} · {tenant.roomNumber != null && tenant.roomNumber !== "" ? `호실 ${tenant.roomNumber}` : "호실 정보 없음"}
    </Link>
    {showOwner && <Link href={listDetailPath("/users", tenant.userId, returnPath)}>임대인 {tenant.userEmail || `#${tenant.userId}`}</Link>}
  </div>} />;
}

export function TenantReferencesCell({ tenant, returnPath }: Props) {
  return <EntityCell primary={<Link href={listDetailPath("/tenants", tenant.tenantId, returnPath)}>임차인 #{tenant.tenantId}</Link>}
    secondary={<Link href={relatedListPath("/properties", { propertyId: tenant.propertyId, propertyTenantsId: tenant.propertyId }, returnPath)}>건물 #{tenant.propertyId}</Link>}
    meta={<Link href={listDetailPath("/users", tenant.userId, returnPath)}>유저 #{tenant.userId}</Link>} />;
}

export function TenantContractCell({ tenant }: { tenant: TenantRecord }) {
  return <EntityCell
    primary={CONTRACT_TYPE_OPTIONS.find((option) => option.value === tenant.contractType)?.label ?? "임대 계약"}
    secondary={<span>{tenant.startDate} → {tenant.endDate ?? "종료일 없음"}</span>}
    meta={tenant.vehicleNumber ? `차량 ${tenant.vehicleNumber}` : tenant.parkingEnabled ? "주차 포함" : undefined}
  />;
}

export function TenantChargesCell({ tenant }: { tenant: TenantRecord }) {
  return <EntityCell
    primary={formatRentSchedule(tenant.rentChargeFrequency, tenant.rentPrice)}
    secondary={<div className="admin-cell-stack">
      <span>월 관리비 {formatManwon(tenant.maintenanceFee)}</span>
      <span>보증금 {formatManwon(tenant.depositAmount)}</span>
    </div>}
    meta={formatBillingSchedule(tenant.billingTiming, tenant.paymentDay, tenant.rentChargeFrequency, tenant.maintenanceFee)}
  />;
}

export function TenantNotificationCell({ tenant }: { tenant: TenantRecord }) {
  return <div className="admin-cell-stack">
    <span>임대인 알림 <Tag color={tenant.notifyEnabled ? "green" : "default"}>{tenant.notifyEnabled ? "켜짐" : "꺼짐"}</Tag></span>
    {tenant.dueAlimtalkEnabled !== undefined && <span>세입자 알림톡 <Tag color={tenant.dueAlimtalkEnabled ? "green" : "default"}>
      {tenant.dueAlimtalkEnabled ? "수신" : "미수신"}
    </Tag></span>}
  </div>;
}
