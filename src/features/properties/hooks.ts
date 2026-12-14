import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CanceledError } from "axios";
import { invalidateRentalIdentityQueries } from "@/lib/query/rental-identity";
import {
  deleteProperty,
  fetchProperties,
  fetchPropertyTenants,
  fetchUserProperties,
  updateProperty,
} from "./api";
import type { PropertiesListParams, PropertyInfo, PropertyTenantsParams, UpdatePropertyRequest, UserPropertySummary } from "./types";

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

export function useUserProperties(userId: number) {
  return useQuery({ queryKey: propertyKeys.user(userId), queryFn: () => fetchUserProperties(userId) });
}

export function usePropertyTenants(propertyId: number | null, page: number, size: number, filters: PropertyTenantsParams = {}) {
  return useQuery({
    queryKey: propertyKeys.tenants(propertyId ?? 0, page, size, filters),
    queryFn: () => fetchPropertyTenants(propertyId as number, { ...filters, page, size }),
    enabled: propertyId !== null,
  });
}

/**
 * 저장 직전에 다시 읽은 건물 정보로 수정을 확인하지 못해 요청을 보내지 않았다. 조회에 실패했으면 그 오류를 담고,
 * 읽었으면 지금 서버 값을 담는다. 건물이 없어졌거나 삭제됐으면 둘 다 없다.
 */
export class PropertyEditCheckError extends Error {
  constructor(readonly latest?: UserPropertySummary, readonly lookupError?: unknown) {
    super("건물 정보를 확인하지 못해 저장하지 않았습니다.");
  }
}

// 입력은 앞뒤 공백을 지우고 빈 주소를 null로 저장한다. 서버 값도 같은 방식으로 맞춰 비교해야
// 생략된 주소나 앞뒤 공백 차이만 있는 주소를 바뀐 것으로 보지 않는다.
export function samePropertyAddress(left?: string | null, right?: string | null) {
  return (left?.trim() || null) === (right?.trim() || null);
}

/** 탈퇴한 유저의 건물 목록은 삭제된 건물도 보존 정보와 함께 돌려준다. 고치거나 등록에 쓸 수 있는 건물은 삭제되지 않은 건물이다. */
export function isActiveProperty(property: Pick<UserPropertySummary, "deletedAt">) {
  return property.deletedAt == null;
}

function sameProperty(left: PropertyInfo, right: PropertyInfo) {
  return left.name.trim() === right.name.trim() && samePropertyAddress(left.address, right.address);
}

export function useUpdateProperty() {
  const queryClient = useQueryClient();
  return useMutation({
    // 수정 창은 창을 열 때의 건물 정보를 보여 준다. 그 뒤 다른 화면이 고친 이름·주소를 창에 남은 이전 값으로 되돌리지
    // 않도록 보내기 직전에 그 유저의 건물 목록을 쿼리 캐시를 거치지 않고 다시 읽어, 창이 보여 준 값(`shown`)과 같을 때만
    // 보낸다. 탈퇴한 유저의 목록에 남은 삭제된 건물은 없어진 건물로 본다. 확인하는 동안 변경 내용을 버리거나 수정 창을
    // 떠났으면(`isCurrent`) 보내지 않는다. 다시 읽은 뒤 서버가 처리하기 전의 동시 수정까지 막으려면 서버의 조건부 갱신이
    // 필요해 감수한다.
    mutationFn: async ({ propertyId, userId, shown, body, isCurrent }: {
      propertyId: number; userId: number; shown: PropertyInfo; body: UpdatePropertyRequest; isCurrent: () => boolean;
    }) => {
      let latest: UserPropertySummary | undefined;
      try {
        latest = (await fetchUserProperties(userId)).properties.find((property) => property.propertyId === propertyId && isActiveProperty(property));
      } catch (error) {
        throw new PropertyEditCheckError(undefined, error);
      }
      if (!latest || !sameProperty(latest, shown)) throw new PropertyEditCheckError(latest);
      if (!isCurrent()) throw new CanceledError("건물 수정 내용을 버려 저장하지 않았습니다.");
      return updateProperty(propertyId, body);
    },
    // 건물명·주소는 임차인·사용자·납부·알림·계약서·알림톡 화면에도 표시된다.
    onSuccess: () => invalidateRentalIdentityQueries(queryClient),
    // 바뀌었거나 없어진 건물을 확인했으면 이전 값을 보여 주는 건물 목록도 다시 불러온다.
    onError: (error) => {
      if (error instanceof PropertyEditCheckError && error.lookupError === undefined) {
        void queryClient.invalidateQueries({ queryKey: propertyKeys.all });
      }
    },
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
