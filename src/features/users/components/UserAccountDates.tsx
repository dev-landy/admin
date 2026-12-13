import { formatKoreanDate } from "@/lib/format/date";
import type { UserSummary } from "../types";
import styles from "./UserAccountDates.module.css";

/** 가입일과 탈퇴일은 같은 계정 수명의 시작과 끝이라 한 칸에 위아래로 붙이고, 줄마다 라벨을 달아 구분한다. */
export function UserAccountDates({ user }: { user: Pick<UserSummary, "createdAt" | "deletedAt"> }) {
  return <div className="admin-cell-stack">
    <span className={styles.line}><span className={styles.label}>가입일:</span><span>{formatKoreanDate(user.createdAt)}</span></span>
    {user.deletedAt != null && <span className={styles.line}>
      <span className={styles.label}>탈퇴일:</span><span>{formatKoreanDate(user.deletedAt)}</span>
    </span>}
  </div>;
}
