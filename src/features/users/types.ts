import type { RentChargeFrequency, BillingTiming, TenantSearchParams } from "@/features/tenants/types";

export type UserRole = "USER" | "ADMIN";
export type OAuthProvider = "KAKAO" | "GOOGLE" | "APPLE";
export type UserStatus = "DRAFT" | "VERIFIED" | "ONBOARDED";
export type UserAccountState = "ALL" | "ACTIVE" | "WITHDRAWN";

export type UserSummary = {
  userId: number;
  email: string;
  /** 전화번호가 없으면 서버가 생략한다. */
  phone?: string | null;
  provider: OAuthProvider;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  /** 탈퇴 여부는 가입 단계와 별개이며, 구버전 API에서는 누락될 수 있다. */
  deletedAt?: string | null;
  /** 현재 등록된 FCM 기기의 OS 집계. 앱이 기기를 보고하기 전 사용자의 OS 보완에만 쓴다. */
  fcmPlatforms?: FcmToken["platform"][] | null;
  /** 앱이 보고한 기기 OS. 최근 90일 안에 두 OS를 모두 쓰면 BOTH이고, 보고 전이면 생략된다. 탈퇴 계정은 탈퇴 시각 기준 마지막 OS다. */
  devicePlatform?: UserDevicePlatform | null;
  /** 최근 90일 기기 중 하나라도 OS 알림을 허용했는지(그 기간 보고가 없으면 마지막 보고 기준). 보고 전 사용자와 탈퇴 계정은 생략된다. */
  pushEnabled?: boolean | null;
  /** 가장 최근 기기 보고 시각. 탈퇴 계정은 생략된다. */
  deviceLastSeenAt?: string | null;
};

export type UserDevicePlatform = "ANDROID" | "IOS" | "BOTH";

export type UserNotifySetting = "notifyDue" | "notifyOverdue" | "notifyContractExpiry" | "notifyContractStart";

/** 생략한 설정은 서버가 유지한다. */
export type UpdateUserNotifySettingsRequest = Partial<Record<UserNotifySetting, boolean>>;

export type UserDetail = {
  deletedAt?: string | null;
  userId: number;
  provider: OAuthProvider;
  role: UserRole;
  status: UserStatus;
  notifyDue: boolean;
  notifyOverdue: boolean;
  /** 계약 만료 3개월 전 알림. */
  notifyContractExpiry: boolean;
  /** 입주·계약 시작 3일 전 알림. 기본값은 꺼짐이다. */
  notifyContractStart: boolean;
  // 임대인이 설정 화면에서 켜고 끄는 값이다(기본 켜짐). 실제 발송은 임차인별 설정(기본 꺼짐)이 결정한다.
  alimtalkEnabled: boolean;
  email: string;
  /** 전화번호가 없으면 서버가 생략한다. */
  phone?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminUserTenant = {
  deletedAt?: string | null;
  createdAt?: string | null;
  maintenanceFee?: number | null;
  parkingEnabled?: boolean;
  vehicleNumber?: string | null;
  tenantId: number;
  userId: number;
  propertyId?: number;
  propertyName?: string | null;
  userEmail?: string | null;
  phone?: string | null;
  contractType?: import("@/features/tenants/types").ContractType;
  name: string;
  roomNumber?: number | string | null;
  rentPrice: number;
  depositAmount?: number | null;
  paymentDay: number;
  // 기존에는 paymentDay만 있었다. PREPAID/POSTPAID는 귀속월 대비 납부월을 정하고,
  // paymentDay와 함께 dueDate를 결정한다.
  billingTiming: BillingTiming;
  rentChargeFrequency: RentChargeFrequency;
  startDate: string;
  endDate?: string | null;
  notifyEnabled: boolean;
};

export type FcmToken = {
  fcmTokenId: number;
  userId: number;
  value: string;
  platform: "ANDROID" | "IOS";
  createdAt: string;
  updatedAt: string;
};

export type UsersListResponse = {
  users: UserSummary[];
  page: number;
  size: number;
  totalElements: number;
};

export type UserListPageParams = { page?: number; size?: number; sort?: string };
export type UserTenantsParams = UserListPageParams & TenantSearchParams;
export type UserFcmTokensParams = UserListPageParams & { platform?: FcmToken["platform"]; fcmTokenId?: number };
export type UserTenantsResponse = { tenants: AdminUserTenant[]; page: number; size: number; totalElements: number };
export type UserFcmTokensResponse = { fcmTokens: FcmToken[]; page: number; size: number; totalElements: number };

export type ImpersonationTokensResponse = {
  accessToken: string;
  refreshToken: string;
};

export type UsersListParams = {
  page?: number;
  size?: number;
  keyword?: string;
  userId?: number;
  provider?: OAuthProvider;
  status?: UserStatus;
  role?: UserRole;
  accountState?: UserAccountState;
  sort?: string;
};
