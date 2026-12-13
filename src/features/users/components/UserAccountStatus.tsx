"use client";

import { Tag } from "antd";
import type { UserSummary } from "../types";
import { USER_STATUS_PRESENTATION } from "../userStatus";

/** Withdrawal is an account lifecycle state, independent of onboarding progress. */
export function UserAccountStatus({ user }: { user: Pick<UserSummary, "status" | "deletedAt"> }) {
  const withdrawn = user.deletedAt != null;
  const presentation = USER_STATUS_PRESENTATION[user.status];
  return <Tag variant="filled" color={withdrawn ? "error" : presentation.color} style={{ marginInlineEnd: 0 }}>
    {withdrawn ? "탈퇴" : presentation.label}
  </Tag>;
}

/** 관리자는 운영자 한 명뿐이라 가입 상태·경로 대신 이 칩 하나로 구분한다. 다른 상태 칩과 겹치지 않게 채워진 기본색을 쓴다. */
export function UserAdminBadge() {
  return <Tag variant="solid" style={{ marginInlineEnd: 0, color: "var(--admin-on-filled)", backgroundColor: "var(--admin-primary-fill)", borderColor: "var(--admin-primary-fill)" }}>
    관리자
  </Tag>;
}
