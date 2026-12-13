"use client";

import { Tag } from "antd";
import type { UserDevicePlatform } from "../types";
import styles from "./UserDevicePlatforms.module.css";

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
  return <Tag variant="outlined" className={styles.badge}
    style={{ marginInlineEnd: 0, color: TONE_COLOR[tone], borderColor: "currentColor", borderStyle: unknown ? "dashed" : "solid",
      backgroundColor: unknown ? "transparent" : "color-mix(in srgb, currentColor 10%, var(--admin-surface))" }}
  >{label}</Tag>;
}

function LabeledChip({ label, showLabel, children }: { label: string; showLabel: boolean; children: React.ReactNode }) {
  return <span className={styles.platforms}>
    {showLabel && <span className={styles.label}>{label}:</span>}
    <span className={styles.badges}>{children}</span>
  </span>;
}

/** 앱이 보고한 기기 정보를 쓰고, 보고 전 사용자는 등록된 FCM 토큰의 OS로 보완한다. 가입 경로로는 추정하지 않는다. */
export function resolveDevicePlatform(devicePlatform?: string | null, fcmPlatforms?: readonly (string | null)[] | null): UserDevicePlatform | null {
  if (devicePlatform === "ANDROID" || devicePlatform === "IOS" || devicePlatform === "BOTH") return devicePlatform;
  const values = Array.isArray(fcmPlatforms) ? fcmPlatforms : [];
  const android = values.includes("ANDROID");
  const ios = values.includes("IOS");
  return android && ios ? "BOTH" : android ? "ANDROID" : ios ? "IOS" : null;
}

/** 탈퇴 계정도 탈퇴 시점까지 보고된 기기로 마지막 OS를 보여준다. */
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
    <Tag variant="filled" color="error" className={styles.badge} style={{ marginInlineEnd: 0 }}>탈퇴</Tag>
  </LabeledChip>;
  const chip = pushEnabled === true ? { label: "On", tone: "on" as const }
    : pushEnabled === false ? { label: "Off", tone: "neutral" as const }
    : { label: "미확인", tone: "unknown" as const };
  return <LabeledChip label="알림" showLabel={showLabel}><StatusChip {...chip} /></LabeledChip>;
}

/** 기기 OS와 알림을 구분선을 사이에 두고 한 줄에 나란히 둔다. 칸이 좁으면 구분선 없이 위아래로 쌓는다. */
export function UserDeviceStatusLine({ children }: { children: React.ReactNode }) {
  return <div className={styles.statusLine}><div className={styles.statusRow}>{children}</div></div>;
}
