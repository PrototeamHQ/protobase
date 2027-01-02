/** @jsxImportSource @protobase/layout */
import { FieldInput, ImageOverlay, Pin } from '@protobase/layout'
import { f, formTemplate, resource } from '@protobase/schema'

export const meterReadings = resource('meter_readings')
  .table('meter_readings')
  .fields({ id: f.bigint().readOnly().dbDefault(), reading: f.integer().min(0), serial_number: f.text().max(40), notes: f.text().max(2000).optional() })
  .primaryKey((r) => r.id)

// Each field where the meter has it. The picture is a file the app's own site serves: put gas-meter.svg, beside this file
// in docs-examples/forms, at that address, or give the full https: address of one of yours.
export const meterReading = formTemplate<typeof meterReadings>('meter-reading', {
  target: { resource: 'meter_readings' },
  access: 'public',
  title: 'Send your meter reading',
  layout: (
    <>
      <ImageOverlay src="/pictures/gas-meter.svg" alt="A gas meter: the counter at the top, the serial number below it">
        <Pin x={0.5} y={0.38} width={0.46} label="Reading">
          <FieldInput source="reading" />
        </Pin>
        <Pin x={0.5} y={0.66} width={0.46} label="Serial number">
          <FieldInput source="serial_number" />
        </Pin>
      </ImageOverlay>
      <FieldInput source="notes" />
    </>
  ),
  thanks: 'Thank you, we have your reading.',
})
