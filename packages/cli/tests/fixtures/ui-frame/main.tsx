// A frame element's page drawn with the app's own components, as a console's toolbar and its dialog would be. A real
// frame connects first (`connect` of @protobase/frame), which puts the app's theme on the page.
import '@protobase/ui/frame.css'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, Dialog, Field, Input, Spinner, showTextsIn } from '@protobase/ui/frame'

const Console = () => {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('web-1')
  return (
    <div className="flex items-center gap-3 p-4">
      <Spinner />
      <span className="text-muted-foreground">Connecting</span>
      <Button variant="primary" onClick={() => setOpen(true)}>Rename</Button>
      {open && (
        <Dialog title="Rename the machine" onClose={() => setOpen(false)} actions={<Button variant="primary" onClick={() => setOpen(false)}>Save</Button>}>
          <Field name="name" label="Name" required>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
        </Dialog>
      )}
    </div>
  )
}

await showTextsIn('en')
const root = document.createElement('div')
document.body.append(root)
createRoot(root).render(<Console />)
