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

/** 탈퇴하면 기기 정보를 지우므로 미확인 대신 값 없음으로 표시한다. */
function WithdrawnValue({ label, showLabel }: { label: string; showLabel: boolean }) {
  return <LabeledChip label={label} showLabel={showLabel}>
    <span className={styles.empty} aria-label="탈퇴 계정 · 정보 없음">-</span>
  </LabeledChip>;
}

export function UserDevicePlatforms({ devicePlatform, fcmPlatforms, withdrawn = false, showLabel = false }: {
  devicePlatform?: string | null;
  fcmPlatforms?: readonly (string | null)[] | null;
  withdrawn?: boolean;
  showLabel?: boolean;
}) {
  if (withdrawn) return <WithdrawnValue label="기기 OS" showLabel={showLabel} />;
  const platform = resolveDevicePlatform(devicePlatform, fcmPlatforms);
  const chip = platform ? PLATFORM_CHIPS[platform] : { label: "미확인", tone: "unknown" as const };
  return <LabeledChip label="기기 OS" showLabel={showLabel}><StatusChip {...chip} /></LabeledChip>;
}

/** 최근 기기 중 하나라도 OS 알림을 허용했으면 on이다. 앱이 아직 보고하지 않은 사용자는 미확인으로 둔다. */
export function UserPushStatus({ pushEnabled, withdrawn = false, showLabel = false }: {
  pushEnabled?: boolean | null;
  withdrawn?: boolean;
  showLabel?: boolean;
}) {
  if (withdrawn) return <WithdrawnValue label="알림" showLabel={showLabel} />;
  const chip = pushEnabled === true ? { label: "on", tone: "on" as const }
    : pushEnabled === false ? { label: "off", tone: "neutral" as const }
    : { label: "미확인", tone: "unknown" as const };
  return <LabeledChip label="알림" showLabel={showLabel}><StatusChip {...chip} /></LabeledChip>;
}

/** 기기 OS와 알림을 구분선을 사이에 두고 한 줄에 나란히 둔다. 칸이 좁으면 구분선 없이 위아래로 쌓는다. */
export function UserDeviceStatusLine({ children }: { children: React.ReactNode }) {
  return <div className={styles.statusLine}><div className={styles.statusRow}>{children}</div></div>;
}
