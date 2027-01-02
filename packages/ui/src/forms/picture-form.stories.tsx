import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ApiError, createStaticSession, type AuthSession, type PublicForm } from '@protobase/client'
import { FieldInput, formPage, ImageOverlay, Pin, Show, Step, Steps, Trans, type LayoutNode } from '@protobase/layout'
import { f, formPath, resource, view } from '@protobase/schema'
import { App } from '../app/app'
import { fakeApi } from '../app/testing/fake-api'

const viewports = { mobile360: { name: 'Mobile 360', styles: { width: '360px', height: '740px' }, type: 'mobile' }, desktop: { name: 'Desktop', styles: { width: '1100px', height: '900px' }, type: 'desktop' } } as const

const meta = { title: 'Form on a picture', parameters: { layout: 'fullscreen', viewport: { options: viewports } } } satisfies Meta
export default meta

// A gas meter: its counter, its serial plate and its tap
const meter = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
<rect width="800" height="600" fill="#e7e9ec"/><rect x="250" y="0" width="46" height="110" fill="#9aa1ab"/><rect x="504" y="0" width="46" height="110" fill="#9aa1ab"/>
<rect x="130" y="100" width="540" height="420" rx="48" fill="#fff" stroke="#b6bcc5" stroke-width="6"/>
<rect x="210" y="170" width="380" height="96" rx="10" fill="#15171b"/><g fill="#2c3038">${[0, 1, 2, 3, 4, 5, 6, 7].map((digit) => `<rect x="${222 + digit * 45}" y="182" width="38" height="72" rx="4"/>`).join('')}</g>
<rect x="250" y="350" width="300" height="70" rx="6" fill="#dfe3e8" stroke="#b6bcc5"/><circle cx="273" cy="82" r="30" fill="#f2c230"/></svg>`)}`

const swaps = resource('swaps')
  .table('swaps')
  .fields({ id: f.integer().readOnly(), reading: f.integer().min(0), serial: f.text(), code: f.text().optional().sensitive(), photo: f.file().optional(), tap: f.enum(['open', 'closed']).optional(), notes: f.text().optional() })
  .primaryKey((r) => r.id)
const shown = view<typeof swaps>('swaps').fields((r) => ({ reading: r.reading.label('Reading'), serial: r.serial.label('Serial number'), tap: r.tap.label('Gas tap').valueLabels({ open: 'Open', closed: 'Closed' }), notes: r.notes.label('Notes'), code: r.code.label('Lock code'), photo: r.photo.label('Photo') }))
const alt = 'A gas meter: the tap on the pipe at the left, the counter at the top and the serial number below it'
const layoutOn = (src: string) => formPage([
  ImageOverlay({
    src,
    alt,
    children: [
      Pin({ x: 0.34, y: 0.12, width: 0.3, label: 'Gas tap', children: FieldInput({ source: 'tap' }) }),
      Pin({ x: 0.5, y: 0.38, width: 0.46, label: 'Reading', children: FieldInput({ source: 'reading' }) }),
      Pin({ x: 0.5, y: 0.66, width: 0.46, label: 'Serial number', children: FieldInput({ source: 'serial', required: true }) }),
    ],
  }),
  FieldInput({ source: 'notes' }),
])
const formOf = (layout: LayoutNode): PublicForm => ({ name: 'meter-reading', access: 'signed_in', version: '1', title: 'Old meter', thanks: 'Thank you.', fields: ['tap', 'reading', 'serial', 'code', 'photo', 'notes'], resource: swaps.toModel(), view: { ...shown.toModel(), createPage: layout as never } })
const swap = formOf(layoutOn(meter))

const signedIn = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'user' })

// What the story's form created, for its checks
const saved: Array<Record<string, unknown>> = []

const MeterForm = ({ form = swap, auth = signedIn, submitForm, upload }: { upload?: () => Promise<never>; form?: PublicForm; auth?: AuthSession; submitForm?: (name: string, values: Record<string, unknown>) => Promise<void> }) => {
  const [client] = useState(() => {
    saved.length = 0
    return fakeApi({ resources: [swaps.toModel()], views: [shown.toModel()], rows: { swaps: [] }, forms: [form], afterWrite: (_, row) => void saved.push(row), ...(submitForm && { submitForm }), ...(upload && { upload }) }).client
  })
  return (
    <div className="h-screen">
      <App client={client} auth={auth} initialUrl={formPath({ name: 'meter-reading' })} />
    </div>
  )
}

export const OnThePicture: StoryObj = { name: 'Fields on a picture', globals: { viewport: { value: 'desktop' } }, render: () => <MeterForm /> }

export const OnAPhone: StoryObj = { name: 'Fields on a picture, on a phone', globals: { viewport: { value: 'mobile360' } }, render: () => <MeterForm /> }

export const OnAPhoneChecks: StoryObj = {
  ...OnAPhone,
  name: 'Fields on a picture, on a phone (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(document.body)
    await userEvent.click(await canvas.findByRole('button', { name: '2: Reading' }))
    let panel = within(await page.findByRole('dialog', { name: '2. Reading' }))
    await waitFor(() => expect(panel.getByLabelText(/Reading/)).toHaveFocus())
    await userEvent.keyboard('12345{Enter}')
    // Enter goes on to the next number, and sends nothing
    panel = within(await page.findByRole('dialog', { name: '3. Serial number' }))
    expect(saved).toEqual([])
    await userEvent.click(panel.getByRole('button', { name: 'Done' }))
    expect(page.queryByRole('dialog')).toBeNull()
    expect(canvas.getByRole('button', { name: '2: Reading, 12345' })).toHaveTextContent('12345')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)

    // Sent with one still to fill in, the form opens it
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    panel = within(await page.findByRole('dialog', { name: '3. Serial number' }))
    await waitFor(() => expect(panel.getByLabelText(/Serial number/)).toHaveFocus())
    await userEvent.keyboard('KX-8842')
    await userEvent.click(panel.getByRole('button', { name: 'Done' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
    expect(saved).toEqual([expect.objectContaining({ reading: 12345, serial: 'KX-8842' })])
  },
}

export const OnThePictureChecks: StoryObj = {
  ...OnThePicture,
  name: 'Fields on a picture (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByLabelText(/Reading/), '12345')
    await userEvent.type(canvas.getByLabelText(/Serial number/), 'KX-8842')
    expect(canvas.queryByRole('button', { name: /^\d: / })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
    expect(saved).toEqual([expect.objectContaining({ reading: 12345, serial: 'KX-8842' })])
  },
}

// A picture that is none, as one whose file is gone
const gone = formOf(layoutOn('data:image/png;base64,AAAA'))

export const WithoutItsPicture: StoryObj = { name: 'Fields on a picture that does not load', globals: { viewport: { value: 'mobile360' } }, render: () => <MeterForm form={gone} /> }

export const WithoutItsPictureChecks: StoryObj = {
  ...WithoutItsPicture,
  name: 'Fields on a picture that does not load (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // What the picture says, and the fields one under another
    expect(await canvas.findByText(alt)).toBeVisible()
    expect(canvas.queryByRole('button', { name: /^\d: / })).toBeNull()
    const [tap, reading, serial] = [canvas.getByLabelText(/Gas tap/), canvas.getByLabelText(/Reading/), canvas.getByLabelText(/Serial number/)]
    expect(reading.getBoundingClientRect().top).toBeGreaterThan(tap.getBoundingClientRect().bottom)
    expect(serial.getBoundingClientRect().top).toBeGreaterThan(reading.getBoundingClientRect().bottom)
    await userEvent.type(reading, '12345')
    await userEvent.type(serial, 'KX-8842')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
    expect(saved).toEqual([expect.objectContaining({ reading: 12345, serial: 'KX-8842' })])
  },
}

// Its names in the visitor's language, and questions asked only while the tap is open: a pin of its own, and one beside the code
const isOpen = '@form.tap = "open"'
const changing: PublicForm = {
  ...formOf(
    formPage([
      FieldInput({ source: 'tap' }),
      ImageOverlay({
        src: meter,
        alt,
        children: [
          Show({ when: isOpen, children: Pin({ x: 0.5, y: 0.38, width: 0.46, label: Trans({ i18nKey: 'counter' }), children: FieldInput({ source: 'reading' }) }) }),
          Pin({ x: 0.5, y: 0.66, width: 0.46, label: Trans({ i18nKey: 'plate' }), children: FieldInput({ source: 'serial' }) }),
          Pin({ x: 0.5, y: 0.86, width: 0.46, label: 'Lock', children: [FieldInput({ source: 'code' }), Show({ when: isOpen, children: FieldInput({ source: 'notes' }) })] }),
        ],
      }),
    ]),
  ),
  texts: { locale: 'nl', messages: { counter: 'Teller', plate: 'Serieplaat' } },
}

export const ChangingPins: StoryObj = { name: 'Numbers that come and go on a picture', globals: { viewport: { value: 'mobile360' } }, render: () => <MeterForm form={changing} /> }

export const ChangingPinsChecks: StoryObj = {
  ...ChangingPins,
  name: 'Numbers that come and go on a picture (checks)',
  tags: ['play', 'phone', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(document.body)
    const pins = () => canvas.getAllByRole('button', { name: /^\d: / }).map((button) => button.getAttribute('aria-label'))
    const tap = await canvas.findByLabelText('Gas tap')
    await waitFor(() => expect(pins()).toEqual(['1: Serieplaat', '2: Lock']))

    // A secret answer shows as given, not as what it is, and a question that does not show is not waited for
    await userEvent.click(canvas.getByRole('button', { name: '2: Lock' }))
    await userEvent.type(within(await page.findByRole('dialog', { name: '2. Lock' })).getByLabelText('Lock code'), '9911')
    await userEvent.click(page.getByRole('button', { name: 'Done' }))
    const lock = canvas.getByRole('button', { name: '2: Lock, filled in' })
    expect(lock).not.toHaveTextContent('9911')
    expect(lock.querySelector('svg')).toBeVisible()

    await userEvent.selectOptions(tap, 'Open')
    await waitFor(() => expect(pins()).toEqual(['1: Teller', '2: Serieplaat', '3: Lock']))
    await userEvent.click(canvas.getByRole('button', { name: '2: Serieplaat' }))
    await userEvent.click(within(await page.findByRole('dialog', { name: '2. Serieplaat' })).getByRole('button', { name: 'Back' }))
    await page.findByRole('dialog', { name: '1. Teller' })
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(page.queryByRole('dialog')).toBeNull())

    await userEvent.selectOptions(tap, 'Closed')
    await waitFor(() => expect(pins()).toEqual(['1: Serieplaat', '2: Lock, filled in']))
  },
}

// Spots in the corners, one of them twice with another between, as a layout may write them
const cornered = formOf(
  formPage([
    FieldInput({ source: 'tap' }),
    ImageOverlay({
      src: meter,
      alt,
      children: [
        Pin({ x: 0, y: 0, width: 0.4, label: 'Top', children: 'Photograph the seal' }),
        Show({ when: isOpen, children: Pin({ x: 1, y: 1, width: 0.4, label: 'Plate', children: [FieldInput({ source: 'notes' }), FieldInput({ source: 'serial', required: true })] }) }),
        Pin({ x: 0, y: 1, width: 0.4, label: 'Counter', children: FieldInput({ source: 'reading' }) }),
        Show({ when: isOpen, children: Pin({ x: 1, y: 1, width: 0.4, label: 'Lock', children: FieldInput({ source: 'code' }) }) }),
      ],
    }),
  ]),
)

// A press in the middle of each of `elements` reaches it, and nothing that covers it
const expectReachable = (elements: readonly Element[]) => {
  for (const element of elements) {
    element.scrollIntoView({ block: 'center' })
    const box = element.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    expect(element.contains(hit), element.getAttribute('aria-label') ?? element.outerHTML.slice(0, 120)).toBe(true)
  }
}

// Whatever `elements` draw stays on the picture
const expectOnPicture = (canvasElement: HTMLElement, elements: readonly Element[]) => {
  const picture = canvasElement.querySelector(`img[alt="${alt}"]`)!.getBoundingClientRect()
  for (const box of elements.map((element) => element.getBoundingClientRect())) {
    expect(box.left).toBeGreaterThanOrEqual(picture.left - 1)
    expect(box.top).toBeGreaterThanOrEqual(picture.top - 1)
    expect(box.right).toBeLessThanOrEqual(picture.right + 1)
    expect(box.bottom).toBeLessThanOrEqual(picture.bottom + 1)
  }
}

export const CornerNumbersChecks: StoryObj = {
  name: 'Numbers in the corners of a picture, two at one spot (checks)',
  globals: { viewport: { value: 'mobile360' } },
  tags: ['play', 'phone', '!dev'],
  render: () => <MeterForm form={cornered} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(document.body)
    const buttons = () => canvas.getAllByRole('button', { name: /^\d: / })
    await userEvent.selectOptions(await canvas.findByLabelText('Gas tap'), 'Open')
    await canvas.findByRole('button', { name: '4: Lock' })
    // As they are written, though the second and the last share a spot
    expect(buttons().map((button) => button.getAttribute('aria-label'))).toEqual(['1: Top', '2: Plate', '3: Counter', '4: Lock'])
    await waitFor(() => expectReachable(buttons()))
    expectOnPicture(canvasElement, buttons())

    // Sent with one to put right behind the first field of its pin, that one takes the focus
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    const plate = within(await page.findByRole('dialog', { name: '2. Plate' }))
    await waitFor(() => expect(plate.getByLabelText(/Serial number/)).toHaveFocus())
    await userEvent.click(plate.getByRole('button', { name: 'Next' }))
    const counter = within(await page.findByRole('dialog', { name: '3. Counter' }))
    await userEvent.click(counter.getByRole('button', { name: 'Next' }))
    await userEvent.click(within(await page.findByRole('dialog', { name: '4. Lock' })).getByRole('button', { name: 'Back' }))
    await userEvent.type(within(await page.findByRole('dialog', { name: '3. Counter' })).getByLabelText(/Reading/), '123456789012')
    await userEvent.keyboard('{Escape}')
    await canvas.findByRole('button', { name: '3: Counter, 123456789012' })
    // A long answer takes more room than a number
    await waitFor(() => expectReachable(buttons()))
    expectOnPicture(canvasElement, buttons())
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  },
}

export const CornerFieldsChecks: StoryObj = {
  name: 'Fields in the corners of a picture (checks)',
  globals: { viewport: { value: 'desktop' } },
  tags: ['play', '!dev'],
  render: () => <MeterForm form={cornered} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.selectOptions(await canvas.findByLabelText('Gas tap'), 'Open')
    const fields = [canvas.getByText('Photograph the seal'), await canvas.findByLabelText('Notes'), canvas.getByLabelText(/Serial number/), canvas.getByLabelText(/Reading/), canvas.getByLabelText('Lock code')]
    await waitFor(() => expectReachable(fields))
    expectOnPicture(canvasElement, fields)
    await userEvent.type(fields[2]!, 'KX-8842')
    await userEvent.type(fields[3]!, '12345')
    await userEvent.type(canvas.getByLabelText('Lock code'), '9911')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
    expect(saved).toEqual([expect.objectContaining({ serial: 'KX-8842', reading: 12345, code: '9911' })])
  },
}

// A picture so low that what its pin holds is taller, over the question after it
const low = formOf(
  formPage([
    ImageOverlay({
      src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 130"><rect width="800" height="130" fill="#e7e9ec"/></svg>')}`,
      alt,
      children: [
        Pin({ x: 0.25, y: 0.9, width: 0.4, label: 'Counter', children: FieldInput({ source: 'reading' }) }),
        Pin({ x: 0.75, y: 0.9, width: 0.4, label: 'Plate', children: [FieldInput({ source: 'serial' }), FieldInput({ source: 'code' })] }),
      ],
    }),
    FieldInput({ source: 'notes' }),
  ]),
)

export const LowPictureChecks: StoryObj = {
  name: 'Fields taller than their picture (checks)',
  globals: { viewport: { value: 'desktop' } },
  tags: ['play', '!dev'],
  render: () => <MeterForm form={low} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const pinned = [await canvas.findByLabelText(/Reading/), canvas.getByLabelText(/Serial number/), canvas.getByLabelText('Lock code')]
    const notes = canvas.getByLabelText('Notes')
    await waitFor(() => {
      for (const field of pinned) expect(field.closest('.absolute')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(notes.getBoundingClientRect().top)
    })
    // What fits stays on the picture
    expectOnPicture(canvasElement, [pinned[0]!.closest('.absolute')!])
    expectReachable([...pinned, notes, canvas.getByRole('button', { name: 'Send' })])
  },
}

const nobody: AuthSession = { ...signedIn, session: async () => undefined }

// Refuses a serial number it knows, as the server of a form for anyone does
const refusingKnown = async (_: string, values: Record<string, unknown>) => {
  if (values.serial === 'KX-1') throw new ApiError({ type: 'urn:protobase:problem:invalid-record', title: 'Bad Request', status: 400, detail: 'serial', errors: [{ field: 'serial', code: 'invalid-record', message: 'This meter was read already' }] })
  saved.push(values)
}

export const PublicChecks: StoryObj = {
  name: 'Fields on a picture, for anyone, refused and sent again (checks)',
  globals: { viewport: { value: 'mobile360' } },
  tags: ['play', 'phone', '!dev'],
  render: () => <MeterForm form={{ ...swap, access: 'public' }} auth={nobody} submitForm={refusingKnown} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(document.body)
    await userEvent.click(await canvas.findByRole('button', { name: '2: Reading' }))
    await userEvent.type(within(await page.findByRole('dialog', { name: '2. Reading' })).getByLabelText(/Reading/), '12345{Enter}')
    await userEvent.type(within(await page.findByRole('dialog', { name: '3. Serial number' })).getByLabelText(/Serial number/), 'KX-1{Enter}')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))

    // The refusal opens the spot it is about, with what was typed
    const serial = within(await page.findByRole('dialog', { name: '3. Serial number' }))
    expect(serial.getByText('This meter was read already')).toBeVisible()
    const input = serial.getByLabelText(/Serial number/)
    await waitFor(() => expect(input).toHaveFocus())
    expect(saved).toEqual([])
    await userEvent.type(input, '2{Enter}')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
    expect(saved).toEqual([expect.objectContaining({ reading: 12345, serial: 'KX-12' })])
  },
}

const photographed = formOf(
  formPage(
    ImageOverlay({
      src: meter,
      alt,
      children: [
        Pin({ x: 0.5, y: 0.3, width: 0.5, label: 'Photo', children: FieldInput({ source: 'photo' }) }),
        Pin({ x: 0.5, y: 0.7, width: 0.5, label: 'Counter', children: FieldInput({ source: 'reading' }) }),
      ],
    }),
  ),
)

// An upload that stays under way until the story lets it fail
let failUpload = () => {}
const slowUpload = () => new Promise<never>((_, reject) => { failUpload = () => reject(new ApiError({ type: 'urn:protobase:problem:unsupported-file', title: 'Unsupported Media Type', status: 415, detail: 'The photo is too dark' })) })

export const KeptContentsChecks: StoryObj = {
  name: 'What a field keeps itself goes along as its spot closes and moves (checks)',
  globals: { viewport: { value: 'desktop' } },
  tags: ['play', '!dev'],
  render: () => <MeterForm form={photographed} upload={slowUpload} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(document.body)
    const frame = canvasElement.firstElementChild as HTMLElement
    frame.style.width = '400px'
    await userEvent.click(await canvas.findByRole('button', { name: '1: Photo' }))
    const photo = within(await page.findByRole('dialog', { name: '1. Photo' }))
    await userEvent.upload(photo.getByLabelText('Choose a file for Photo'), new File(['x'], 'meter.png', { type: 'image/png' }))
    const progress = await photo.findByRole('status', { name: /Photo/ })

    // On to the next spot and back, the upload is still under way in the same field
    await userEvent.click(photo.getByRole('button', { name: 'Next' }))
    const reading = within(await page.findByRole('dialog', { name: '2. Counter' })).getByLabelText(/Reading/)
    await userEvent.type(reading, '123')
    await userEvent.click(page.getByRole('button', { name: 'Back' }))
    expect(within(await page.findByRole('dialog', { name: '1. Photo' })).getByRole('status', { name: /Photo/ })).toBe(progress)

    // A phone turned on its side puts the same fields on the picture, where the upload says why it failed
    frame.style.width = '900px'
    await waitFor(() => expect(page.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(canvas.getByLabelText(/Reading/)).toBe(reading))
    expect(reading).toHaveValue('123')
    failUpload()
    expect(await canvas.findByText('The photo is too dark')).toBeVisible()
    frame.style.width = '400px'
    await userEvent.click(await canvas.findByRole('button', { name: '1: Photo, has a field to put right' }))
    expect(within(await page.findByRole('dialog', { name: '1. Photo' })).getByText('The photo is too dark')).toBeVisible()
  },
}

// Widths no field fits in, close beside each other
const thin = formOf(
  formPage(
    ImageOverlay({
      src: meter,
      alt,
      narrow: 'inline',
      children: [
        Pin({ x: 0.5, y: 0.3, width: 0.01, label: 'Counter', children: FieldInput({ source: 'reading' }) }),
        Pin({ x: 0.55, y: 0.35, width: 0.03, label: 'Plate', children: FieldInput({ source: 'serial' }) }),
        Pin({ x: 1, y: 0.9, width: 0.02, label: 'Lock', children: FieldInput({ source: 'code' }) }),
      ],
    }),
  ),
)

const thinChecks = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const canvas = within(canvasElement)
  const fields = [await canvas.findByLabelText(/Reading/), canvas.getByLabelText(/Serial number/), canvas.getByLabelText('Lock code')]
  const boxes = fields.map((field) => field.closest('.absolute')!)
  await waitFor(() => expectReachable(fields))
  // Each control has room to type in, and stays inside what holds it, between the sides of the picture; what a low one
  // has no room for goes below it
  const picture = canvas.getByRole('img').getBoundingClientRect()
  for (const [at, field] of fields.entries()) {
    expect(boxes[at]!.getBoundingClientRect().left).toBeGreaterThanOrEqual(picture.left - 1)
    expect(boxes[at]!.getBoundingClientRect().right).toBeLessThanOrEqual(picture.right + 1)
    expect(field.getBoundingClientRect().width).toBeGreaterThan(100)
    expect(field.getBoundingClientRect().right).toBeLessThanOrEqual(boxes[at]!.getBoundingClientRect().right)
  }
  await userEvent.type(fields[0]!, '12345')
  await userEvent.type(fields[1]!, 'KX-8842')
  await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
  expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
}

export const ThinPinsChecks: StoryObj = { name: 'Spots too narrow for their fields (checks)', globals: { viewport: { value: 'desktop' } }, tags: ['play', '!dev'], render: () => <MeterForm form={thin} />, play: thinChecks }

export const ThinPinsOnAPhoneChecks: StoryObj = { name: 'Spots too narrow for their fields, on a phone (checks)', globals: { viewport: { value: 'mobile360' } }, tags: ['play', 'phone', '!dev'], render: () => <MeterForm form={thin} />, play: thinChecks }

export const UploadFailsBehindChecks: StoryObj = {
  name: 'An upload that fails behind a closed spot holds the form (checks)',
  globals: { viewport: { value: 'mobile360' } },
  tags: ['play', 'phone', '!dev'],
  render: () => <MeterForm form={photographed} upload={slowUpload} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(document.body)
    const dialog = async (name: string) => within(await page.findByRole('dialog', { name }))
    await userEvent.click(await canvas.findByRole('button', { name: '1: Photo' }))
    const photo = await dialog('1. Photo')
    await userEvent.upload(photo.getByLabelText('Choose a file for Photo'), new File(['x'], 'meter.png', { type: 'image/png' }))
    await photo.findByRole('status', { name: /Photo/ })
    await userEvent.click(photo.getByRole('button', { name: 'Next' }))
    await userEvent.type((await dialog('2. Counter')).getByLabelText(/Reading/), '123{Enter}')

    // Still on its way: the form waits for it, and opens where it is
    await canvas.findByRole('button', { name: '1: Photo, has a field to put right' })
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await (await dialog('1. Photo')).findByText('Still uploading. Wait a moment, then send it.')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Next' }))
    await dialog('2. Counter')

    // It fails while another spot is open, which its own says
    failUpload()
    await userEvent.click(page.getByRole('button', { name: 'Done' }))
    await canvas.findByRole('button', { name: '1: Photo, has a field to put right' })
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    const refused = await dialog('1. Photo')
    expect(refused.getByText('The photo is too dark')).toBeVisible()
    expect(refused.getByText('This file was not uploaded. Choose it again, or remove it.')).toBeVisible()
    expect(saved).toEqual([])

    // Taken out, the form goes without it
    await userEvent.click(refused.getByRole('button', { name: 'Remove' }))
    await userEvent.keyboard('{Escape}')
    await canvas.findByRole('button', { name: '1: Photo' })
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
    expect(saved).toEqual([expect.objectContaining({ reading: 123 })])
  },
}

// The photo with other help once the tap is open: one field, in either branch
const branched = formOf(
  formPage([
    FieldInput({ source: 'tap' }),
    Show({ when: isOpen, children: FieldInput({ source: 'photo', help: 'With the tap in view.' }), fallback: FieldInput({ source: 'photo', help: 'The whole meter.' }) }),
    FieldInput({ source: 'reading' }),
  ]),
)

export const UploadInAnotherBranchChecks: StoryObj = {
  name: 'An upload goes on as its field is drawn elsewhere (checks)',
  tags: ['play', '!dev'],
  render: () => <MeterForm form={branched} upload={slowUpload} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.upload(await canvas.findByLabelText('Choose a file for Photo'), new File(['x'], 'meter.png', { type: 'image/png' }))
    await userEvent.type(canvas.getByLabelText(/Reading/), '123')
    await userEvent.selectOptions(canvas.getByLabelText('Gas tap'), 'Open')
    expect(await canvas.findByText('With the tap in view.')).toBeVisible()
    expect(canvas.getByRole('status', { name: /Photo/ })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByText('Still uploading. Wait a moment, then send it.')).toBeVisible()
    failUpload()
    const remove = await canvas.findByRole('button', { name: 'Remove' })
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByText('This file was not uploaded. Choose it again, or remove it.')).toBeVisible()
    expect(saved).toEqual([])
    await userEvent.click(remove)
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    expect(await canvas.findByRole('status')).toHaveTextContent('Thank you.')
    expect(saved).toEqual([expect.objectContaining({ reading: 123 })])
  },
}

// A picture in the second of three steps, and a field in the first
const stepped = formOf(
  formPage(
    Steps({
      children: [
        Step({ name: 'tap', label: 'Tap', children: FieldInput({ source: 'tap' }) }),
        Step({ name: 'meter', label: 'Meter', children: ImageOverlay({ src: meter, alt, children: [Pin({ x: 0.5, y: 0.38, width: 0.5, label: 'Counter', children: FieldInput({ source: 'reading' }) }), Pin({ x: 0.5, y: 0.66, width: 0.5, label: 'Plate', children: FieldInput({ source: 'serial' }) })] }) }),
        Step({ name: 'notes', label: 'Notes', children: FieldInput({ source: 'notes' }) }),
      ],
    }),
  ),
)

export const EarlierStepChecks: StoryObj = {
  name: 'A spot on an earlier step to put right (checks)',
  globals: { viewport: { value: 'mobile360' } },
  tags: ['play', 'phone', '!dev'],
  render: () => <MeterForm form={stepped} submitForm={refusingKnown} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(document.body)
    await userEvent.click(await canvas.findByRole('link', { name: 'Next' }))
    await userEvent.click(await canvas.findByRole('button', { name: '1: Counter' }))
    await userEvent.type(within(await page.findByRole('dialog', { name: '1. Counter' })).getByLabelText(/Reading/), '123{Enter}')
    await userEvent.type(within(await page.findByRole('dialog', { name: '2. Plate' })).getByLabelText(/Serial number/), 'KX-1{Enter}')
    await userEvent.click(canvas.getByRole('link', { name: 'Next' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Send' }))
    // Back on the step with the picture, at the spot refused
    const plate = within(await page.findByRole('dialog', { name: '2. Plate' }))
    await waitFor(() => expect(plate.getByLabelText(/Serial number/)).toHaveFocus())
    expect(plate.getByText('This meter was read already')).toBeVisible()
  },
}
