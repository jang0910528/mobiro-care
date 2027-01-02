import { Component, type ReactNode } from 'react'

/** 화면을 그리다 오류가 나도 하얀 화면으로 끝나지 않게 한다. 번역과 설정을 못 쓰는 때라 두 언어를 함께 적는다 */
export class Safe extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return <div className="fullpage"><p>화면을 여는 중에 문제가 생겼습니다.<br />Đã xảy ra lỗi khi mở trang.</p><button type="button" className="btn" onClick={() => location.reload()}>다시 열기 / Tải lại</button><small className="muted">{this.state.error.message.slice(0, 200)}</small></div>
  }
}
