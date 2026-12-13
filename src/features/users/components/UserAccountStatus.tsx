"use client";

import { Tag } from "antd";
import type { UserSummary } from "../types";
import { USER_STATUS_PRESENTATION } from "../userStatus";

/** 탈퇴는 가입 단계와 별개인 계정 수명 상태라 가입 단계보다 앞서 보여준다. */
export function UserAccountStatus({ user }: { user: Pick<UserSummary, "status" | "deletedAt"> }) {
  const withdrawn = user.deletedAt != null;
  const presentation = USER_STATUS_PRESENTATION[user.status];
  return <Tag variant="filled" color={withdrawn ? "error" : presentation.color} style={{ marginInlineEnd: 0 }}>
    {withdrawn ? "탈퇴" : presentation.label}
  </Tag>;
}

/** 관리자는 운영자 한 명뿐이라 사용 중인 관리자 계정은 가입 상태 칩 대신 이 칩으로 구분한다. 다른 상태 칩과 겹치지 않게 진한 기본색으로 채운다. */
export function UserAdminBadge() {
  return <Tag variant="solid" style={{ marginInlineEnd: 0, color: "var(--admin-on-filled)", backgroundColor: "var(--admin-primary-fill)", borderColor: "var(--admin-primary-fill)" }}>
    관리자
  </Tag>;
}
