const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * 36자 표준 표기의 UUID인지. 서버와 기기 저장소에서 받은 id를 주소나 요청에 쓰기 전에 본다.
 * 첫 화면이 쓰므로 만들기(uuid의 uuidV7)와 나눠 둔다. 만들기는 거래를 입력하는 화면에서만 쓴다(#805).
 */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}
