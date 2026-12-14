/** 구독 기간은 UTC 시각(Instant)이므로, 서버 현지 시각 문자열인 다른 사용자 시각과 달리 한국 시간으로 바꿔 표시한다. */
export function formatSubscriptionTime(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date);
}

/** datetime-local 입력값은 운영자 브라우저의 시간대와 관계없이 한국 시간으로 해석한다. */
export function parseGrantExpiration(value: string, now = Date.now()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+09:00`);
  if (!Number.isFinite(date.getTime()) || date.getTime() <= now) return null;
  if (new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 16) !== value) return null;
  return date.toISOString();
}
