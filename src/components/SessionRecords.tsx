"use client";

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

type SessionRecords = {
  get: (key: string) => unknown;
  /** `undefined`를 넘기면 그 기록을 지운다. */
  set: (key: string, value: unknown) => void;
};

const SessionRecordsContext = createContext<SessionRecords | null>(null);

/**
 * 로그인한 동안 화면을 옮겨도 남겨야 하는 기록이다. 관리자 영역이 로그인한 동안에만 제공하므로 로그아웃하면 함께
 * 사라지고, 이전 로그인에서 보낸 요청의 늦은 응답은 다음 로그인의 기록에 남지 않는다.
 */
export function SessionRecordsProvider({ children }: { children: ReactNode }) {
  const [records, setRecords] = useState<ReadonlyMap<string, unknown>>(() => new Map());
  const value = useMemo<SessionRecords>(() => ({
    get: (key) => records.get(key),
    set: (key, record) => setRecords((previous) => {
      const next = new Map(previous);
      if (record === undefined) next.delete(key);
      else next.set(key, record);
      return next;
    }),
  }), [records]);
  return <SessionRecordsContext.Provider value={value}>{children}</SessionRecordsContext.Provider>;
}

export function useSessionRecords(): SessionRecords {
  const records = useContext(SessionRecordsContext);
  if (!records) throw new Error("SessionRecordsProvider 안에서만 로그인 세션 기록을 쓸 수 있습니다.");
  return records;
}
