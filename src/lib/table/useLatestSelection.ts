import { useState } from "react";

export const UNLISTED_SELECTION_NOTICE = "지금 목록에 없어 마지막으로 불러온 정보를 보여 줍니다.";

/**
 * 목록에서 고른 행을 상세로 보여 준다. 목록을 다시 받으면 같은 ID의 최신 행을 돌려주고, 다음 페이지로 밀려나거나
 * 조건에서 빠져 지금 목록에 없으면 마지막으로 받은 행을 돌려준다. `rows`에는 조회 결과를 그대로 넘긴다.
 */
export function useLatestSelection<T>(rows: readonly T[], idOf: (row: T) => number) {
  const [selected, setSelected] = useState<T | null>(null);
  const latest = selected === null ? undefined : rows.find((row) => idOf(row) === idOf(selected));
  if (latest !== undefined && latest !== selected) setSelected(latest);
  return { selected: latest ?? selected, listed: latest !== undefined, select: setSelected };
}
