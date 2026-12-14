import type { Page } from '@playwright/test'
import type { Project } from '../src/orx.ts'
import { composer, expect, test } from '../src/test.ts'

async function gripBox(page: Page) {
  const box = await page.getByRole('separator', { name: 'Resize message box' }).boundingBox()
  if (!box) throw new Error('The composer resize grip is not on screen')
  return box
}

async function dragGrip(page: Page, by: number) {
  const box = await gripBox(page)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + by, { steps: 5 })
  await page.mouse.up()
}

test('a bundled orx skill picked from the slash menu reaches the agent', async ({ page, project, agent }) => {
  agent.script('run `orx skill orx-figures`', [{ say: 'Loaded the figures skill.' }])
  await project.open(page)

  await composer(page).click()
  await composer(page).pressSequentially('/orx-fig')
  await page.getByRole('button', { name: /^Orx figures/ }).click()
  await composer(page).pressSequentially('Plot the loss.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()

  await expect(page.getByText('Loaded the figures skill.')).toBeVisible()
})

test('a composer dragged short still grows with the draft', async ({ page, project }) => {
  await project.open(page)
  const firstLine = page.getByText('First line', { exact: true })

  await test.step('dragged to its smallest, it grows as lines are added', async () => {
    await dragGrip(page, 200)
    await composer(page).click()
    await composer(page).pressSequentially('First line')
    for (const line of ['Second line', 'Third line']) {
      await composer(page).press('Shift+Enter')
      await composer(page).pressSequentially(line)
    }
    await expect(firstLine).toBeInViewport({ ratio: 1 })
  })

  await test.step('dragged below a tall draft, it stays short until a new line', async () => {
    const tall = (await gripBox(page)).y
    await dragGrip(page, 200)
    const short = (await gripBox(page)).y
    expect(short).toBeGreaterThan(tall)
    await composer(page).pressSequentially(' and more')
    await expect(composer(page)).toContainText('Third line and more')
    expect((await gripBox(page)).y).toBe(short)
    await composer(page).press('Shift+Enter')
    await expect.poll(async () => (await gripBox(page)).y).toBeLessThanOrEqual(tall)
  })
})

// WebKit ends a composition before it dispatches the Return that ended it. CodeMirror then drops
// that keydown in Safari as the Return that confirmed a candidate, which WebKit sends as keyCode
// 229; a Korean input method commits its syllable and passes the Return on as keyCode 13.
async function openInSafari(page: Page, project: Project) {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'vendor', { get: () => 'Apple Computer, Inc.' }))
  await project.open(page)
}

async function endCompositionWithReturn(page: Page, data: string, keyCode: number) {
  await composer(page).evaluate((element, { data, keyCode }) => {
    element.dispatchEvent(new CompositionEvent('compositionend', { data, bubbles: true }))
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode, bubbles: true, cancelable: true }))
  }, { data, keyCode })
}

test('in Safari, Return after a Hangul syllable sends the message', async ({ page, project, agent }) => {
  agent.script('안녕하세요', [{ say: 'Received the Hangul message.' }])
  await openInSafari(page, project)

  await composer(page).fill('안녕하세요')
  await endCompositionWithReturn(page, '요', 13)

  await expect(page.getByText('Received the Hangul message.')).toBeVisible()
})

test('in Safari, Return that confirms a candidate leaves it in the draft', async ({ page, project, agent }) => {
  agent.script('日本語の文', [{ say: 'Received the confirmed draft.' }])
  await openInSafari(page, project)

  await composer(page).fill('日本語')
  await endCompositionWithReturn(page, '日本語', 229)
  await composer(page).press('End')
  await composer(page).pressSequentially('の文')
  await composer(page).press('Enter')

  await expect(page.getByText('Received the confirmed draft.')).toBeVisible()
})
