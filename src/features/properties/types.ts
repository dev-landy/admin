import type { TenantSearchParams, TenantSummary } from "@/features/tenants/types";

export type PropertySummary = {
  propertyId: number;
  userId: number;
  /** 소유자 행이 없거나 삭제됐으면 서버가 생략한다. */
  userEmail?: string | null;
  name: string;
  /** 주소가 없으면 서버가 생략한다. */
  address?: string | null;
  activeTenantCount: number;
  createdAt: string;
  updatedAt: string;
};

export type UserPropertySummary = Omit<PropertySummary, "userId" | "userEmail"> & {
  deletedAt?: string | null;
  retainedTenantCount?: number | null;
};

export type PropertiesListResponse = {
  properties: PropertySummary[];
  page: number;
  size: number;
  totalElements: number;
};

export type UserPropertiesResponse = { properties: UserPropertySummary[] };

export type PropertiesListParams = {
  sort?: string;
  page?: number;
  size?: number;
  userId?: number;
  propertyId?: number;
  keyword?: string;
};

/** 건물 수정 창이 보여 주는 이름·주소다. */
export type PropertyInfo = { name: string; address?: string | null };

export type UpdatePropertyRequest = {
  name: string;
  address?: string | null;
  clearAddress?: boolean;
};

export type UpdatePropertyResponse = {
  propertyId: number;
  userId: number;
  name: string;
  address?: string | null;
};

/** 건물의 임차인 목록은 일반 임차인 목록과 같은 응답을 쓴다. */
export type PropertyTenant = TenantSummary;

export type PropertyTenantsResponse = {
  tenants: PropertyTenant[];
  page: number;
  size: number;
  totalElements: number;
};

export type PropertyTenantsParams = { page?: number; size?: number; sort?: string } & Omit<TenantSearchParams, "propertyId">;
