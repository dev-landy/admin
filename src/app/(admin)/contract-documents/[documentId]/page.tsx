"use client";

import { Suspense, use } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Spin } from "antd";
import { ContractDocumentReview } from "@/features/contract-documents/components/ContractDocumentReview";
import { contractListReturnPath, contractReviewPosition } from "@/features/contract-documents/navigation";

function ContractDocumentReviewContent({ documentId }: { documentId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const listPath = contractListReturnPath(searchParams.get("returnTo"));
  const size = Number(new URLSearchParams(listPath.split("?")[1]).get("size") ?? 20);
  const position = contractReviewPosition(searchParams.get("position"), size);
  return <ContractDocumentReview key={documentId} documentId={documentId} onBack={() => router.push(listPath)}
    continuation={{ returnPath: listPath, position, onNavigate: (path) => router.push(path) }} />;
}

export default function ContractDocumentReviewPage({ params }: { params: Promise<{ documentId: string }> }) {
  // 계약서 ID는 UUID다. 서버가 돌려주는 소문자 표기로 맞춰 주소의 대소문자와 관계없이 같은 캐시와 등록 상태를 쓴다.
  const documentId = use(params).documentId.toLowerCase();
  return <Suspense fallback={<Spin style={{ display: "block", textAlign: "center", margin: "80px 0" }} />}>
    <ContractDocumentReviewContent documentId={documentId} />
  </Suspense>;
}
