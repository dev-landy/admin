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
