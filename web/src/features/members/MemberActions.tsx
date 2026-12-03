import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError } from '../../api/apiError'
import ConfirmDialog, { type ConfirmFailure } from '../../components/ConfirmDialog'
import { useToast } from '../../components/ToastContext'
import { DeniedHere, denialOf, goneHere } from '../access/denial'
import {
  CHANGE_ROLE,
  failureTextOf,
  offlineReasonOf,
  REMOVE_MEMBER,
  TRANSFER_OWNERSHIP,
  type ActionWords,
} from '../connection/offlineAction'
import { useConnection } from '../connection/useConnection'
import { LEDGERS_KEY } from '../ledgers/ledgers'
import { changeRole, memberRoleText, membersKey, removeMember, transferOwnership, type Member } from './members'

export type Kind = 'role' | 'transfer' | 'remove'

/** 확인 창을 연 동작과 대상 */
export interface Ask {
  kind: Kind
  member: Member
}

/** 권한 바꾸기의 대상 권한. 편집 가능이면 보기 전용, 그 밖(보기 전용)이면 편집 가능이다 */
function otherRole({ role }: Member): 'MEMBER' | 'VIEWER' {
  return role === 'MEMBER' ? 'VIEWER' : 'MEMBER'
}

interface Question {
  title: string
  description: string
  actionLabel: string
  words: ActionWords
  done: string
}

/** 확인 창의 글(L-05 (4)(5)(7)). 내보내기 끝 문장은 owner 결정(2026-12-02, 발견한 불일치 15번)이다 */
function questionOf({ kind, member }: Ask): Question {
  const name = member.displayName
  if (kind === 'role') {
    const target = memberRoleText(otherRole(member))
    return {
      title: `${name} 님을 ${target}으로 바꿀까요?`,
      description:
        otherRole(member) === 'VIEWER'
          ? '거래를 보고 내보내기만 할 수 있게 돼요. 이 사람의 기기에서 보내지 않은 입력은 보낼 수 없게 돼요.'
          : '거래, 계좌, 카테고리를 만들고 고칠 수 있게 돼요',
      actionLabel: '바꾸기',
      words: CHANGE_ROLE,
      done: `${name} 님을 ${target}으로 바꿨어요`,
    }
  }
  if (kind === 'transfer') {
    return {
      title: `${name} 님에게 소유권을 넘길까요?`,
      description: `넘기면 나는 편집 가능이 돼요. 구성원 관리, 초대, 열람 링크, 장부 삭제는 ${name} 님이 하게 돼요. 지금 있는 초대와 열람 링크는 모두 쓸 수 없게 되고, 필요하면 ${name} 님이 새로 만들어요.`,
      actionLabel: '넘기기',
      words: TRANSFER_OWNERSHIP,
      done: `${name} 님이 소유자가 됐어요`,
    }
  }
  return {
    title: `${name} 님을 내보낼까요?`,
    description: `${name} 님이 적은 거래는 장부에 남아요. 내보내면 이 장부를 볼 수 없게 돼요. 내보낸 사람은 지금 있는 초대로 다시 들어올 수 없어요. 다시 받으려면 초대를 새로 만들어야 해요.`,
    actionLabel: '내보내기',
    words: REMOVE_MEMBER,
    done: `${name} 님을 내보냈어요`,
  }
}

function send(ledgerId: string, { kind, member }: Ask): Promise<void> {
  if (kind === 'role') return changeRole(ledgerId, member.id, otherRole(member))
  if (kind === 'transfer') return transferOwnership(ledgerId, member.id)
  return removeMember(ledgerId, member.id)
}

/** 동작을 보낸다. 지금 장부가 아닌 이 장부를 그사이 볼 수 없게 됐으면 화면이 그 자리에 알리도록 바꿔 던진다 */
async function run(ledgerId: string, ask: Ask, current: boolean): Promise<void> {
  try {
    await send(ledgerId, ask)
  } catch (error) {
    throw goneHere(error, current)
  }
}

/** 그사이 바뀌어 더 할 수 없는 경우의 문구(L-05 그사이 바뀐 경우). 없으면 다시 해 볼 수 있는 실패다 */
function changedMeanwhile(error: unknown, { kind, member }: Ask): string | undefined {
  if (!(error instanceof ApiError)) return undefined
  // 넘기기는 받을 사람이 장부에 없으면 404가 아니라 userId의 NOT_FOUND다(서버 S7)
  const left =
    error.status === 404 ||
    (kind === 'transfer' && error.status === 400 && error.fieldErrors.some(({ field, code }) => field === 'userId' && code === 'NOT_FOUND'))
  if (left) return '이미 장부를 나간 구성원이에요'
  if (kind !== 'transfer' || error.status !== 409) return undefined
  // 받을 사람이 소유한 장부가 이미 상한(20)이다(#753). 지운 장부도 영구 삭제 전까지 세므로 지우라고 하지 않는다(designer #761)
  if (error.code === 'LEDGER_LIMIT_REACHED')
    return `${member.displayName} 님은 이미 장부 20개를 가지고 있어 넘길 수 없어요. 다른 구성원을 골라 주세요.`
  return '편집 가능 구성원에게만 넘길 수 있어요'
}

/**
 * 구성원 줄의 버튼이 여는 확인 창과 그 처리. 성공하면 목록 사본을 고쳐 바로 보이고 다시 받는다. 내가 그사이 소유자가 아니게
 * 됐으면(403) 창을 닫고 목록을 다시 받는다. N-02는 공통 틀이 보인다. 다만 지금 장부가 아닌 이 장부에서 그사이 빠졌으면
 * 창을 닫고 `gone`으로 화면이 그 자리에 알린다(#711).
 */
export function useMemberActions(ledgerId: string, current: boolean) {
  const queryClient = useQueryClient()
  const showToast = useToast()
  const online = useConnection() === 'online'
  const [ask, setAsk] = useState<Ask>()
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState<ConfirmFailure>()
  const [ended, setEnded] = useState(false)
  const [gone, setGone] = useState(false)
  const mutation = useMutation({ mutationFn: (next: Ask) => run(ledgerId, next, current) })
  const queryKey = membersKey(ledgerId)

  function refetch() {
    void queryClient.invalidateQueries({ queryKey })
  }

  function applied({ kind, member }: Ask) {
    void queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData<Member[]>(queryKey, (list) => {
      if (kind === 'remove') return list?.filter(({ id }) => id !== member.id)
      if (kind === 'role') return list?.map((item) => (item.id === member.id ? { ...item, role: otherRole(member) } : item))
      // 넘기면 나는 편집 가능이다. 받은 사람을 맨 위로 올리는 순서는 다시 받은 목록이 맞춘다
      return list?.map((item) => ({ ...item, role: item.id === member.id ? 'OWNER' : item.role === 'OWNER' ? 'MEMBER' : item.role }))
    })
    refetch()
    // 구성원 수(L-01)와 내 권한(전환기, 다른 화면)이 바뀐다
    if (kind !== 'role') void queryClient.invalidateQueries({ queryKey: LEDGERS_KEY, exact: true })
    if (kind === 'transfer') void queryClient.invalidateQueries({ queryKey: ['me'] })
  }

  function start(next: Ask) {
    mutation.reset()
    setFailure(undefined)
    setEnded(false)
    setAsk(next)
    setOpen(true)
  }

  function close() {
    setOpen(false)
    if (ended) refetch()
  }

  function act() {
    if (!ask) return
    const { words, done } = questionOf(ask)
    mutation.mutate(ask, {
      onSuccess() {
        applied(ask)
        setOpen(false)
        showToast(done)
      },
      onError(error) {
        if (error instanceof DeniedHere) {
          setOpen(false)
          setGone(true)
          refetch()
          void queryClient.invalidateQueries({ queryKey: LEDGERS_KEY, exact: true })
          void queryClient.invalidateQueries({ queryKey: ['me'] })
          return
        }
        if (denialOf(error)) {
          setOpen(false)
          refetch()
          return
        }
        const changed = changedMeanwhile(error, ask)
        setEnded(changed !== undefined)
        setFailure({ message: changed ?? failureTextOf(error, words), focus: changed ? 'close' : 'action' })
      },
    })
  }

  const question = ask && questionOf(ask)
  const dialog = question && (
    <ConfirmDialog
      open={open}
      title={question.title}
      description={question.description}
      closeLabel="닫기"
      actionLabel={failure ? '다시 시도' : question.actionLabel}
      actionKind={ask.kind === 'remove' ? 'danger' : 'primary'}
      actionHidden={ended}
      busy={mutation.isPending || mutation.isSuccess}
      failure={failure}
      actionDisabled={!online}
      reason={!online ? offlineReasonOf(question.words) : undefined}
      onClose={close}
      onAction={act}
    />
  )
  return { start, dialog, busyId: mutation.isPending ? ask?.member.id : undefined, online, gone }
}
