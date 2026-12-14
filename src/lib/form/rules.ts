import type { FormRule } from "antd";

/** 서버 문자열 컬럼(VARCHAR(255))에 저장할 수 있는 최대 글자 수다. */
export const MAX_TEXT_LENGTH = 255;

/**
 * 서버의 255자 제한을 보내기 전에 확인한다. antd 문자열 max 규칙은 서로게이트 쌍을 한 글자로 세므로
 * 서버의 코드 포인트 길이 검증과 같은 기준이다.
 */
export const maxTextLengthRule: FormRule = {
  max: MAX_TEXT_LENGTH,
  message: `${MAX_TEXT_LENGTH}자 이하로 입력하세요.`,
};

/**
 * 정수 입력의 원문을 범위 안의 정수로 바꾼다. 숫자 입력 컴포넌트는 쉼표·공백·지수 표기를 지우거나 반올림해
 * 다른 수로 바꾸므로, 원문이 십진 숫자만으로 이뤄졌을 때만 받아들인다.
 */
export function parseIntegerText(value: unknown, min: number, max: number): number | undefined {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^\d+$/.test(text)) return undefined;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : undefined;
}

/**
 * 원문이 범위 안의 정수가 아니면 거절한다. 빈 값은 required 규칙이 맡고, 공백만 있는 원문은 여기서 거절한다.
 * 함께 쓰는 required 규칙에 whitespace를 붙이면 antd가 문자열 타입 검사를 더해 숫자 값을 거절하므로 붙이지 않는다.
 */
export function integerTextRule(min: number, max: number, message: string): FormRule {
  return {
    validator: (_rule, value: unknown) =>
      value == null || value === "" || parseIntegerText(value, min, max) !== undefined
        ? Promise.resolve()
        : Promise.reject(new Error(message)),
  };
}
