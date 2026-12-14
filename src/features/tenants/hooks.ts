import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { propertyKeys } from "@/features/properties/hooks";
import { userKeys } from "@/features/users/hooks";
import { invalidateRentalIdentityQueries } from "@/lib/query/rental-identity";
import { correctTenantContractType, fetchTenants, fetchTenant, updateTenant, deleteTenant } from "./api";
import type { CorrectableContractType, TenantDetail, TenantsListParams, UpdateTenantRequest } from "./types";

export const tenantKeys = {
  all: ["tenants"] as const,
  lists: ["tenants", "list"] as const,
  list: (p: TenantsListParams) => [...tenantKeys.lists, p] as const,
  detail: (id: number) => ["tenants", id] as const,
};

export function useTenants(params: TenantsListParams) {
  return useQuery({ queryKey: tenantKeys.list(params), queryFn: () => fetchTenants(params) });
}

export function useTenant(tenantId: number) {
  return useQuery({ queryKey: tenantKeys.detail(tenantId), queryFn: () => fetchTenant(tenantId) });
}

export function useCorrectTenantContractType({ tenantId, userId, propertyId }: TenantDetail) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (contractType: CorrectableContractType) => correctTenantContractType(tenantId, contractType),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: tenantKeys.detail(tenantId) }),
      client.invalidateQueries({ queryKey: tenantKeys.lists }),
      client.invalidateQueries({ queryKey: userKeys.tenants(userId) }),
      client.invalidateQueries({ queryKey: propertyId == null ? propertyKeys.all : propertyKeys.tenantLists(propertyId) }),
    ]),
  });
}

export function useUpdateTenant(tenantId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateTenantRequest) => updateTenant(tenantId, body),
    // 임차인 이름·호실은 건물·사용자의 임차인 목록과 납부·알림·계약서·알림톡 화면에도 표시된다.
    onSuccess: () => { void invalidateRentalIdentityQueries(qc); },
  });
}

export function useDeleteTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deleteTenant(id),
    // 납부 이력은 남지만 삭제한 임차인의 이름·호실은 다른 화면에서도 빠진다.
    onSuccess: () => { void invalidateRentalIdentityQueries(qc); },
  });
}
