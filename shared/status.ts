// 예약 상태 머신. 서버가 유일한 판정자이고 화면은 버튼 표시용으로만 참조한다.
export type Status = 'requested' | 'confirmed' | 'checked_in' | 'inspecting' | 'awaiting_approval' | 'in_repair' | 'completed' | 'paid' | 'closed' | 'cancelled' | 'no_show' | 'disputed'
export type Actor = 'customer' | 'shop' | 'admin' | 'system'

const T: Record<Status, Partial<Record<Status, Actor[]>>> = {
  requested: { confirmed: ['shop', 'admin', 'system'], cancelled: ['customer', 'shop', 'admin'] },
  confirmed: { checked_in: ['shop'], cancelled: ['customer', 'shop', 'admin'], no_show: ['shop', 'admin'] },
  checked_in: { inspecting: ['shop'], disputed: ['customer'], cancelled: ['admin'] },
  inspecting: { awaiting_approval: ['shop'], in_repair: ['shop'], disputed: ['customer'], cancelled: ['admin'] },
  awaiting_approval: { in_repair: ['customer'], disputed: ['customer'], cancelled: ['admin'] },
  in_repair: { awaiting_approval: ['shop'], completed: ['shop'], disputed: ['customer'], cancelled: ['admin'] },
  completed: { paid: ['shop'], disputed: ['customer'] },
  paid: { closed: ['customer', 'admin', 'system'], disputed: ['customer'] },
  closed: { disputed: ['customer'] },
  no_show: { disputed: ['customer'] },
  disputed: { closed: ['admin'], cancelled: ['admin'] },
  cancelled: {},
}
export const canMove = (from: Status, to: Status, actor: Actor) => !!T[from][to]?.includes(actor)
export const ACTIVE: Status[] = ['requested', 'confirmed', 'checked_in', 'inspecting', 'awaiting_approval', 'in_repair', 'completed', 'paid', 'disputed']
/** 정비소 작업장(예약 시간 칸)을 차지하는 상태 */
export const OCCUPYING: Status[] = ['requested', 'confirmed', 'checked_in', 'inspecting', 'awaiting_approval', 'in_repair']
export const TRACK: Status[] = ['requested', 'confirmed', 'checked_in', 'inspecting', 'in_repair', 'completed', 'paid', 'closed']
