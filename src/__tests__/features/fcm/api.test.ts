import { sendToToken } from "@/features/fcm/api";
import { apiClient } from "@/lib/api/client";

jest.mock("@/lib/api/client", () => ({
  apiClient: { post: jest.fn() },
}));

const mockPost = jest.mocked(apiClient.post);

beforeEach(() => {
  mockPost.mockReset();
});

test("등록 토큰 ID는 경로로, 확인한 소유 유저 ID와 메시지는 본문으로 보낸다", async () => {
  mockPost.mockResolvedValue({ data: { messageId: "message-id" } });

  await sendToToken({ fcmTokenId: 7, expectedUserId: 77, title: "제목", body: "본문" });

  expect(mockPost).toHaveBeenCalledWith("/v1/admin/fcm-tokens/7/test-messages", {
    expectedUserId: 77,
    title: "제목",
    body: "본문",
  });
});
