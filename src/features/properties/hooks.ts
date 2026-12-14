import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateRentalIdentityQueries } from "@/lib/query/rental-identity";
import {
  deleteProperty,
  fetchProperties,
  fetchPropertyTenants,
  fetchUserProperties,
  updateProperty,
} from "./api";
import type { PropertiesListParams, PropertyTenantsParams, UpdatePropertyRequest } from "./types";

export const propertyKeys = {
  all: ["properties"] as const,
  list: (params: PropertiesListParams) => ["properties", "list", params] as const,
  user: (userId: number) => ["properties", "user", userId] as const,
  tenantLists: (propertyId: number) => ["properties", propertyId, "tenants"] as const,
  tenants: (propertyId: number, page: number, size: number, filters: PropertyTenantsParams = {}) =>
    [...propertyKeys.tenantLists(propertyId), page, size, filters] as const,
};

export function useProperties(params: PropertiesListParams, enabled = true) {
  return useQuery({ queryKey: propertyKeys.list(params), queryFn: () => fetchProperties(params), enabled });
}

export function userPropertiesQueryOptions(userId: number) {
  return queryOptions({ queryKey: propertyKeys.user(userId), queryFn: () => fetchUserProperties(userId) });
}

export function useUserProperties(userId: number) {
  return useQuery(userPropertiesQueryOptions(userId));
}

export function usePropertyTenants(propertyId: number | null, page: number, size: number, filters: PropertyTenantsParams = {}) {
  return useQuery({
    queryKey: propertyKeys.tenants(propertyId ?? 0, page, size, filters),
    queryFn: () => fetchPropertyTenants(propertyId as number, { ...filters, page, size }),
    enabled: propertyId !== null,
  });
}

export function useUpdateProperty() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ propertyId, body }: { propertyId: number; body: UpdatePropertyRequest }) =>
      updateProperty(propertyId, body),
    // 건물명·주소는 임차인·사용자·납부·알림·계약서·알림톡 화면에도 표시된다.
    onSuccess: () => invalidateRentalIdentityQueries(queryClient),
  });
}

export function useDeleteProperty() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteProperty,
    // 삭제한 건물의 이름은 사용자·계약서 같은 다른 화면에서도 빠진다.
    onSuccess: () => invalidateRentalIdentityQueries(queryClient),
  });
}
