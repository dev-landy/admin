import { act, fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import ContractReviewPage from "@/app/(admin)/contract-documents/[documentId]/page";

let mockQuery = "";
const mockPush = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }), useSearchParams: () => new URLSearchParams(mockQuery) }));
jest.mock("@/features/contract-documents/api", () => ({ fetchContractDocuments: jest.fn() }));
jest.mock("@/features/contract-documents/components/ContractDocumentReview", () => ({
  ContractDocumentReview: ({ documentId, onBack, continuation }: { documentId: string; onBack: () => void; continuation: { returnPath: string; position: number } }) =>
    <div data-testid="review" data-return-path={continuation.returnPath} data-position={continuation.position}>{documentId}<button onClick={onBack}>목록으로</button></div>,
}));
beforeEach(() => { mockPush.mockClear(); mockQuery = ""; });
async function renderPage(documentId = "document-1") {
  const params = Promise.resolve({ documentId });
  await act(async () => {
    render(<Suspense fallback="loading"><ContractReviewPage params={params} /></Suspense>);
    await params;
  });
}

test("완료 탭의 상세에서 원래 탭·페이지·행 수로 복귀한다", async () => {
  mockQuery = new URLSearchParams({ returnTo: "/contract-documents?status=completed&page=3&size=50", position: "8" }).toString();
  await renderPage();
  expect(screen.getByTestId("review")).toHaveAttribute("data-position", "8");
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(mockPush).toHaveBeenCalledWith("/contract-documents?status=completed&page=3&size=50");
});

test("외부 반환 주소를 전달해도 계약서 목록으로만 복귀한다", async () => {
  mockQuery = new URLSearchParams({ returnTo: "javascript:alert(1)", position: "-1" }).toString();
  await renderPage();
  expect(screen.getByTestId("review")).toHaveAttribute("data-position", "0");
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  expect(mockPush).toHaveBeenCalledWith("/contract-documents");
});

test("주소의 계약서 ID는 대소문자와 관계없이 서버가 돌려주는 소문자 표기로 검수 화면에 넘긴다", async () => {
  await renderPage("6F9619FF-8B86-D011-B42D-00C04FC964FF");
  expect(screen.getByTestId("review")).toHaveTextContent("6f9619ff-8b86-d011-b42d-00c04fc964ff");
});
