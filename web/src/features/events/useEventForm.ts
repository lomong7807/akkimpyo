import { useFormFields } from '../../components/useFormFields'
import { eventFields, newEventValues, validateEvent } from './eventForm'
import { ledgerNow } from './eventPeriod'

export type EventForm = ReturnType<typeof useEventForm>

/** 이벤트 만들기(F-02)의 칸. 시작의 처음 값은 장부 시간대로 본 지금이다. */
export function useEventForm() {
  return useFormFields({ fields: eventFields, initialValues: newEventValues(ledgerNow()), validate: validateEvent })
}
