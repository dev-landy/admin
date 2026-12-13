"use client";

import type { CSSProperties, ReactNode } from "react";
import { Tag } from "antd";
import { AppleFilled } from "@ant-design/icons";
import type { OAuthProvider, UserDevicePlatform } from "../types";
import { OAUTH_PROVIDER_LABELS } from "../oauthProvider";
import styles from "./UserStatusChips.module.css";

type ChipTone = "android" | "ios" | "both" | "on" | "neutral" | "unknown";

const TONE_COLOR: Record<ChipTone, string> = {
  android: "var(--admin-link)",
  ios: "var(--admin-purple-text)",
  both: "var(--admin-teal-text)",
  on: "var(--admin-success-text)",
  neutral: "var(--admin-text-secondary)",
  unknown: "var(--admin-text-muted)",
};

const PLATFORM_CHIPS: Record<UserDevicePlatform, { label: string; tone: ChipTone }> = {
  ANDROID: { label: "Android", tone: "android" },
  IOS: { label: "iOS", tone: "ios" },
  BOTH: { label: "Both", tone: "both" },
};

function StatusChip({ label, tone }: { label: string; tone: ChipTone }) {
  // 미확인은 상태가 아니라 정보가 없다는 뜻이라 점선 테두리에 배경 없이 둔다.
  const unknown = tone === "unknown";
  return <Tag variant="outlined" className={styles.chip}
    style={{ marginInlineEnd: 0, color: TONE_COLOR[tone], borderColor: "currentColor", borderStyle: unknown ? "dashed" : "solid",
      backgroundColor: unknown ? "transparent" : "color-mix(in srgb, currentColor 10%, var(--admin-surface))" }}
  >{label}</Tag>;
}

function LabeledChip({ label, showLabel, children }: { label: string; showLabel: boolean; children: ReactNode }) {
  return <span className={styles.group}>
    {showLabel && <span className={styles.label}>{label}:</span>}
    <span className={styles.chips}>{children}</span>
  </span>;
}

function KakaoMark() {
  return <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden focusable="false">
    <path fill="currentColor" d="M12 3C6.48 3 2 6.48 2 10.8c0 2.78 1.86 5.22 4.66 6.6l-.95 3.5c-.08.3.26.54.52.37l4.15-2.75c.53.06 1.07.1 1.62.1 5.52 0 10-3.49 10-7.8S17.52 3 12 3z" />
  </svg>;
}

function GoogleMark() {
  return <svg viewBox="0 0 48 48" width="12" height="12" aria-hidden focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>;
}

/**
 * 가입 경로는 각 서비스의 로그인 버튼 색으로 채운 칩이다. 기기 OS·알림의 테두리 칩, 가입 상태의 연한 색 칩과 색부터 달라 겹치지 않는다.
 * 카카오는 노란 바탕, 애플은 테마의 글자색을 뒤집은 흑백, 구글은 중립 바탕에 네 색 로고다.
 */
const PROVIDER_CHIPS: Record<OAuthProvider, { mark: ReactNode; style: CSSProperties }> = {
  KAKAO: { mark: <KakaoMark />, style: { color: "rgba(0, 0, 0, 0.85)", backgroundColor: "#fee500", borderColor: "#fee500" } },
  APPLE: { mark: <AppleFilled />, style: { color: "var(--admin-surface)", backgroundColor: "var(--admin-text)", borderColor: "var(--admin-text)" } },
  GOOGLE: { mark: <GoogleMark />, style: { color: "var(--admin-text)", backgroundColor: "var(--admin-surface)", borderColor: "var(--admin-border-strong)" } },
};

export function UserSignupProvider({ provider, showLabel = false }: { provider: OAuthProvider; showLabel?: boolean }) {
  const chip = PROVIDER_CHIPS[provider];
  const label = OAUTH_PROVIDER_LABELS[provider] ?? provider;
  return <LabeledChip label="가입 경로" showLabel={showLabel}>
    {chip
      ? <Tag variant="filled" className={`${styles.chip} ${styles.provider}`} style={{ marginInlineEnd: 0, ...chip.style }}>
        <span className={styles.providerMark} aria-hidden>{chip.mark}</span>{label}
      </Tag>
      : <span>{label}</span>}
  </LabeledChip>;
}

/**
 * 앱이 보고한 기기 정보를 쓰고, 보고 전 사용자는 삭제되지 않은 FCM 토큰의 OS로 보완한다. 가입 경로로는 추정하지 않는다.
 * 토큰 보완은 최근 90일 기준 없이 남은 토큰을 모두 본다.
 */
function resolveDevicePlatform(devicePlatform?: string | null, fcmPlatforms?: readonly (string | null)[] | null): UserDevicePlatform | null {
  if (devicePlatform === "ANDROID" || devicePlatform === "IOS" || devicePlatform === "BOTH") return devicePlatform;
  const values = Array.isArray(fcmPlatforms) ? fcmPlatforms : [];
  const android = values.includes("ANDROID");
  const ios = values.includes("IOS");
  return android && ios ? "BOTH" : android ? "ANDROID" : ios ? "IOS" : null;
}

/** 탈퇴 계정도 탈퇴 시점까지 보고된 기기로 마지막 OS를 보여주고, 보고 기록이 없으면 미확인으로 둔다. */
export function UserDevicePlatforms({ devicePlatform, fcmPlatforms, showLabel = false }: {
  devicePlatform?: string | null;
  fcmPlatforms?: readonly (string | null)[] | null;
  showLabel?: boolean;
}) {
  const platform = resolveDevicePlatform(devicePlatform, fcmPlatforms);
  const chip = platform ? PLATFORM_CHIPS[platform] : { label: "미확인", tone: "unknown" as const };
  return <LabeledChip label="기기 OS" showLabel={showLabel}><StatusChip {...chip} /></LabeledChip>;
}

/**
 * 최근 기기 중 하나라도 OS 알림을 허용했으면 On이다. 앱이 아직 보고하지 않은 사용자는 미확인으로 둔다.
 * 탈퇴 계정은 알림을 받을 수 없으므로 권한 대신 상태 칸과 같은 탈퇴 칩을 보여준다.
 */
export function UserPushStatus({ pushEnabled, withdrawn = false, showLabel = false }: {
  pushEnabled?: boolean | null;
  withdrawn?: boolean;
  showLabel?: boolean;
}) {
  if (withdrawn) return <LabeledChip label="알림" showLabel={showLabel}>
    <Tag variant="filled" color="error" className={styles.chip} style={{ marginInlineEnd: 0 }}>탈퇴</Tag>
  </LabeledChip>;
  const chip = pushEnabled === true ? { label: "On", tone: "on" as const }
    : pushEnabled === false ? { label: "Off", tone: "neutral" as const }
    : { label: "미확인", tone: "unknown" as const };
  return <LabeledChip label="알림" showLabel={showLabel}><StatusChip {...chip} /></LabeledChip>;
}

/** 가입 경로·기기 OS·알림을 구분선을 사이에 두고 한 줄에 나란히 둔다. 칸이 좁으면 구분선 없이 위아래로 쌓는다. */
export function UserStatusLine({ children }: { children: ReactNode }) {
  return <div className={styles.statusLine}><div className={styles.statusRow}>{children}</div></div>;
}
