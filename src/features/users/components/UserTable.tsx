"use client";

import type { ListSortControl } from "@/lib/navigation/useListSort";

import { useRouter } from "next/navigation";
import { App, Button } from "antd";
import type { TableColumnsType } from "antd";

import { RecordCard } from "@/components/RecordCard";
import { EntityCell } from "@/components/EntityCell";
import { RowActions } from "@/components/RowActions";
import { PagedTable } from "@/components/PagedTable";
import { parseProblemDetail } from "@/lib/api/problem";
import { listDetailPath, relatedListPath } from "@/lib/navigation/listReturn";
import { formatKoreanDate } from "@/lib/format/date";
import { useDeleteUser } from "../hooks";
import type { UserSummary, UserRole, OAuthProvider, UserStatus } from "../types";
import { UserDeviceStatusLine, UserDevicePlatforms, UserPushStatus, UserSignupProvider } from "./UserDevicePlatforms";
import { UserAccountStatus, UserAdminBadge } from "./UserAccountStatus";

/** 가입일과 탈퇴일은 같은 계정 수명의 시작과 끝이라 한 칸에 위아래로 붙여 둔다. */
function UserAccountDates({ user }: { user: UserSummary }) {
  return <div className="admin-cell-stack">
    <span>가입일 {formatKoreanDate(user.createdAt)}</span>
    {user.deletedAt != null && <span>탈퇴일 {formatKoreanDate(user.deletedAt)}</span>}
  </div>;
}

/**
 * 카드는 칸을 두 열 격자에 순서대로 채우므로 탈퇴일을 별도 칸으로 두면 기기 OS·알림 줄 아래로 밀려 가입일과 멀어진다.
 * 탈퇴일은 가입일 칸 안에 같은 라벨 모양으로 이어 붙인다.
 */
function UserCardSignupDate({ user }: { user: UserSummary }) {
  return <>
    {formatKoreanDate(user.createdAt)}
    {user.deletedAt != null && <div className="admin-record-subfield">
      <div className="admin-record-subfield-label">탈퇴일</div>
      {formatKoreanDate(user.deletedAt)}
    </div>}
  </>;
}

// 관리자는 운영자 한 명뿐이고 나머지는 모두 사용자라, 역할은 관리자 행에서만 칩으로 드러낸다.
const isAdmin = (user: UserSummary) => user.role === "ADMIN";

type Props = {
  sortControl?: ListSortControl;
  returnPath?: string;
  data: UserSummary[];
  loading: boolean;
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number, size: number) => void;
  filters: { provider?: OAuthProvider; role?: UserRole; status?: UserStatus };
  onFilterChange: (key: string, value: string | undefined) => void;
};

export function UserTable({ sortControl, returnPath = "/users", data, loading, page, pageSize, total, onPageChange }: Props) {
  const router = useRouter();
  const { notification } = App.useApp();
  const { mutateAsync: deleteUser, isPending: isDeleting, variables: deletingId } = useDeleteUser();

  function renderActions(user: UserSummary) {
    if (user.deletedAt != null) return <Button size="small" onClick={() => router.push(listDetailPath("/users", user.userId, returnPath))}>상세</Button>;
    return <RowActions subject={`유저 #${user.userId}`} loading={isDeleting && deletingId === user.userId} disabled={isDeleting}
        primary={<Button size="small" onClick={() => router.push(listDetailPath("/users", user.userId, returnPath))}>상세</Button>}
        items={[
          { key: "payments", label: "납부 내역", href: relatedListPath("/payments", { userId: user.userId }, returnPath) },
          { key: "notifications", label: "알림 내역", href: relatedListPath("/notifications", { userId: user.userId }, returnPath) },
          { type: "divider" },
          {
            key: "delete", label: "사용자 삭제", danger: true,
            confirm: { title: "유저를 삭제하시겠습니까?", description: `유저 #${user.userId} · ${user.email} 계정을 삭제합니다. 삭제 후에는 되돌릴 수 없습니다.`, okText: "삭제" },
            onClick: () => deleteUser(user.userId, {
              onSuccess: () => notification.success({ title: `유저 #${user.userId}를 삭제했습니다.` }),
              onError: (error) => { const problem = parseProblemDetail(error); notification.error({ title: problem?.title ?? "삭제 실패", description: problem?.detail }); },
            }),
          },
        ]}
      />; }

  const columns: TableColumnsType<UserSummary> = [
    {
      title: "사용자", key: "identity", width: 290,
      render: (_, user) => <EntityCell primary={user.email} secondary={user.phone || "전화번호 없음"} meta={`유저 #${user.userId}`}>
        <UserDeviceStatusLine>
          <UserSignupProvider provider={user.provider} showLabel />
          <UserDevicePlatforms devicePlatform={user.devicePlatform} fcmPlatforms={user.fcmPlatforms} showLabel />
          <UserPushStatus pushEnabled={user.pushEnabled} withdrawn={user.deletedAt != null} showLabel />
        </UserDeviceStatusLine>
      </EntityCell>,
    },
    {
      title: "상태", key: "account", width: 120,
      render: (_, user) => isAdmin(user) ? <UserAdminBadge /> : <UserAccountStatus user={user} />,
    },
    { title: "이력", key: "dates", width: 180, render: (_, user) => <UserAccountDates user={user} /> },
    {
      title: "작업", key: "action", width: 124, fixed: "right",
      render: (_, user) => renderActions(user),
    },
  ];

  const compactColumns: TableColumnsType<UserSummary> = columns;
  const wideColumns: TableColumnsType<UserSummary> = [
    { ...columns[0], render: (_, user) => <EntityCell primary={user.email} meta={`유저 #${user.userId}`} /> },
    { title: "전화번호", dataIndex: "phone", width: 160, render: (value: string | null) => value || "미등록" },
    { title: "가입 경로", dataIndex: "provider", width: 120, render: (value: OAuthProvider) => <UserSignupProvider provider={value} /> },
    { title: "기기 OS", key: "devicePlatform", width: 120, render: (_, user) => <UserDevicePlatforms devicePlatform={user.devicePlatform} fcmPlatforms={user.fcmPlatforms} /> },
    { title: "알림", key: "pushEnabled", width: 100, render: (_, user) => <UserPushStatus pushEnabled={user.pushEnabled} withdrawn={user.deletedAt != null} /> },
    { ...columns[1], key: "status" },
    columns[2], columns[3],
  ];

  return <PagedTable sortControl={sortControl} columns={wideColumns} compactColumns={compactColumns}
    columnSizing={{
      identity: { min: 300, preferred: 580, grow: 2 },
      account: { min: 120, preferred: 140 },
      dates: { min: 180, preferred: 220, grow: 1 },
    }}
    renderCard={(user) => <RecordCard ariaLabel={`유저 #${user.userId} ${user.email}`} title={user.email}
      subtitle={user.phone || "전화번호 미등록"} meta={`유저 #${user.userId}`}
      extra={isAdmin(user) ? <UserAdminBadge /> : <UserAccountStatus user={user} />}
      fields={[
        { label: "가입 경로", value: <UserSignupProvider provider={user.provider} /> },
        { label: "가입일", value: <UserCardSignupDate user={user} /> },
        { label: "기기 OS", value: <UserDevicePlatforms devicePlatform={user.devicePlatform} fcmPlatforms={user.fcmPlatforms} /> },
        { label: "알림", value: <UserPushStatus pushEnabled={user.pushEnabled} withdrawn={user.deletedAt != null} /> },
      ]}
      actions={renderActions(user)} />}
    dataSource={data} loading={loading} rowKey={(user) => String(user.userId)}
    page={page} pageSize={pageSize} total={total} onPageChange={onPageChange}
    ariaLabel="사용자 목록" emptyText="조건에 맞는 사용자가 없습니다. 필터를 초기화하거나 다른 검색어로 조회해 주세요." />;
}
