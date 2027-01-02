/** 제조사 칸을 눌러 창에서 고른다. 이름이 비어 있으면 '전체'를 고른다 */
export async function pickMake(p: any, at: string, name: string) {
  await p.locator(`${at} button[name=make]`).click()
  const list = p.locator('dialog .mklist'); await list.waitFor()
  await (name ? list.getByRole('button', { name, exact: true }) : list.locator('.any button')).click(); await list.waitFor({ state: 'detached' })
}
