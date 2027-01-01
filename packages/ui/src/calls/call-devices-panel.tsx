import type { deviceKinds, CallDevice } from '@protobase/client/calls'
import { Button } from '../primitives/button'
import { ResponsiveDialog } from '../primitives/responsive-dialog'
import { Select } from '../primitives/select'
import { type Devices } from './devices'
import { text } from './messages'
import { deviceOptions, type useCallDevices } from './use-call-devices'

type Props = ReturnType<typeof useCallDevices> & { deviceKinds: typeof deviceKinds; devices?: Devices; open: boolean; onClose: () => void }

export const CallDevicesPanel = ({ deviceKinds, devices, list, speaker, select, failed, open, onClose }: Props) => (
  <ResponsiveDialog title={text('devices')} open={open} onClose={onClose} actions={<Button onClick={onClose}>{text('close')}</Button>}>
    <div className="flex flex-col gap-4">
      {(['microphone', 'camera', 'speaker'] satisfies CallDevice[]).map((source) => {
        if (source === 'speaker' ? typeof HTMLMediaElement.prototype.setSinkId !== 'function' : !devices?.[source]) return null
        const selected = source === 'speaker' ? speaker : devices?.[source]?.getSettings().deviceId
        const { options, value } = deviceOptions(list, deviceKinds[source], selected)
        return (
          <label key={source} className="flex flex-col gap-1 text-sm">
            {text(source)}
            <Select value={value} onChange={(event) => select(source, event.target.value)}>
              <option value="">{text('systemDefault')}</option>
              {options.map((item, index) => (
                <option key={item.deviceId} value={item.deviceId}>{item.label || text('deviceNumber', { number: index + 1 })}</option>
              ))}
            </Select>
          </label>
        )
      })}
      {failed && <p role="alert">{text('deviceFailed')}</p>}
    </div>
  </ResponsiveDialog>
)
