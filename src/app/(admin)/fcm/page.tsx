"use client";

import { RelatedPageBack } from "@/components/RelatedPageBack";

import { PageHeader } from "@/components/PageHeader";
import { FcmTokenSendCard } from "@/features/fcm/components/FcmTokenSendCard";

export default function FcmPage() {
  return (
    <>
      <PageHeader title="FCM 테스트" description="대상 기기를 확인한 뒤 테스트 알림을 발송하세요." extra={<RelatedPageBack />} />
      <div className="admin-operation-workspace" style={{ maxWidth: "none" }}>
        <FcmTokenSendCard />
      </div>
    </>
  );
}
