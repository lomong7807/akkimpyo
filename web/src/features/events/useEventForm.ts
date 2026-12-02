import { useFormFields } from '../../components/useFormFields'
import { eventFields, newEventValues, validateEvent, type EventValues } from './eventForm'
import { ledgerNow } from './eventPeriod'

export type EventForm = ReturnType<typeof useEventForm>

/** 이벤트 만들기·수정(F-02)의 칸. 처음 값을 주지 않으면 만들기의 처음 값이다(시작은 장부 시간대로 본 지금). */
export function useEventForm(initialValues?: EventValues) {
  return useFormFields({ fields: eventFields, initialValues: initialValues ?? newEventValues(ledgerNow()), validate: validateEvent })
}
